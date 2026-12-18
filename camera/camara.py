import asyncio
import json
import math
import re
import sys
import time

import cv2
import mediapipe as mp
import websockets

clients = set()

# 只允許這些網頁連線，避免其他網站偷讀臉部、手部資料。
# 換了網址（例如自己的網域）請加在這裡。
ALLOWED_ORIGINS = [
    "https://t114ac2011-hub.github.io",                      # GitHub Pages
    re.compile(r"https?://(localhost|127\.0\.0\.1)(:\d+)?"),  # 本機 python -m http.server
]


async def handler(ws):
    clients.add(ws)
    try:
        await ws.wait_closed()
    finally:
        clients.discard(ws)


async def broadcast(data):
    if clients:
        msg = json.dumps(data)
        await asyncio.gather(*[c.send(msg) for c in clients], return_exceptions=True)


def clamp(v, lo=0.0, hi=1.0):
    return max(lo, min(hi, v))


def dist(a, b):
    return math.hypot(a.x - b.x, a.y - b.y)


def eye_open(lm, outer, inner, upper, lower):
    """眼睛張開程度 0(閉)~1(睜大)"""
    r = abs(lm[lower].y - lm[upper].y) / max(dist(lm[outer], lm[inner]), 1e-6)
    return clamp((r - 0.12) / (0.28 - 0.12))


def head_from_face(lm):
    """用 Face Mesh 特徵點算出頭的位置與轉向"""
    nose, chin = lm[1], lm[152]
    cheek_l, cheek_r = lm[234], lm[454]
    eye_a, eye_b = lm[33], lm[263]
    face_w = max(dist(cheek_l, cheek_r), 1e-6)
    mid_eye_x = (eye_a.x + eye_b.x) / 2
    mid_eye_y = (eye_a.y + eye_b.y) / 2

    # 轉頭（左右）：鼻子相對於兩頰中點的偏移
    yaw = (nose.x - (cheek_l.x + cheek_r.x) / 2) / face_w * 2
    # 抬頭低頭：鼻子在「眼睛到下巴」之間的位置
    ratio = (nose.y - mid_eye_y) / max(chin.y - mid_eye_y, 1e-6)
    pitch = (ratio - 0.55) * 4
    # 歪頭：兩眼連線的角度（正值＝畫面上順時針）
    left, right = sorted([eye_a, eye_b], key=lambda p: p.x)
    roll = math.degrees(math.atan2(right.y - left.y, right.x - left.x))
    # 嘴巴張開
    mouth = clamp((lm[14].y - lm[13].y) / max(chin.y - mid_eye_y, 1e-6) / 0.25)
    # 眨眼（取兩眼平均）
    eye = (eye_open(lm, 33, 133, 159, 145) + eye_open(lm, 263, 362, 386, 374)) / 2

    return {
        "present": True,
        "x": round(mid_eye_x, 3),
        "y": round(mid_eye_y, 3),
        "size": round(face_w, 3),  # 越大＝離鏡頭越近
        "yaw": round(clamp(yaw, -1, 1), 3),
        "pitch": round(clamp(pitch, -1, 1), 3),
        "roll": round(clamp(roll, -45, 45), 1),
        "mouth": round(mouth, 3),
        "eye": round(eye, 3),
    }


EMPTY_HEAD = {"present": False, "x": 0.5, "y": 0.4, "size": 0.3,
              "yaw": 0, "pitch": 0, "roll": 0, "mouth": 0, "eye": 1}


def open_camera():
    """用法：py camara.py 1（鏡頭編號）｜py camara.py --list（列出可用鏡頭）｜py camara.py http://手機IP:4747/video（網路串流）"""
    arg = sys.argv[1] if len(sys.argv) > 1 else "0"
    if arg.isdigit():
        return cv2.VideoCapture(int(arg), cv2.CAP_DSHOW)
    return cv2.VideoCapture(arg)


def list_cameras():
    for i in range(6):
        cap = cv2.VideoCapture(i, cv2.CAP_DSHOW)
        if cap.isOpened():
            ok, frame = cap.read()
            print(f"鏡頭 {i}：可用，解析度 {frame.shape[1]}x{frame.shape[0]}" if ok else f"鏡頭 {i}：開得起來但沒有畫面")
        cap.release()


def process(hands, face, frame):
    """在背景執行緒做影像辨識，避免卡住 WebSocket。"""
    frame = cv2.flip(frame, 1)  # 鏡像
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    rgb.flags.writeable = False
    return hands.process(rgb), face.process(rgb)


async def tracking_loop():
    hands = mp.solutions.hands.Hands(
        max_num_hands=2,
        min_detection_confidence=0.6,
        min_tracking_confidence=0.6,
    )
    face = mp.solutions.face_mesh.FaceMesh(
        max_num_faces=1,
        min_detection_confidence=0.6,
        min_tracking_confidence=0.6,
    )
    cap = None
    idle_since = None

    smooth_y = 0.5
    head_s = None  # 平滑後的頭部數值

    while True:
        # 沒有網頁連線時釋放鏡頭，讓瀏覽器的「掃臉登記」可以使用同一支鏡頭
        if not clients:
            idle_since = idle_since or time.monotonic()
            if cap is not None and time.monotonic() - idle_since > 3:
                cap.release()
                cap = None
                print("沒有網頁連線，已釋放鏡頭")
            await asyncio.sleep(0.2)
            continue
        idle_since = None

        if cap is None:
            cap = open_camera()
            if not cap.isOpened():
                print("鏡頭打不開（可能正被瀏覽器的掃臉頁使用），2 秒後重試…")
                cap.release()
                cap = None
                await asyncio.sleep(2)
                continue
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            print("已開啟鏡頭，開始追蹤")

        ok, frame = await asyncio.to_thread(cap.read)
        if not ok:
            print("讀不到鏡頭畫面，重新開啟…")
            cap.release()
            cap = None
            await asyncio.sleep(1)
            continue

        hand_res, face_res = await asyncio.to_thread(process, hands, face, frame)

        # --- 手 ---
        data = {"present": False, "x": 0.5, "y": 0.5, "pinch": 0.0}
        if hand_res.multi_hand_landmarks:
            lm = hand_res.multi_hand_landmarks[0].landmark
            wrist, thumb, index = lm[0], lm[4], lm[8]
            pinch = math.hypot(thumb.x - index.x, thumb.y - index.y)
            smooth_y = smooth_y * 0.8 + wrist.y * 0.2
            data = {
                "present": True,
                "x": round(wrist.x, 3),
                "y": round(smooth_y, 3),
                "pinch": round(pinch, 3),
            }

        # --- 頭 ---
        head = dict(EMPTY_HEAD)
        if face_res.multi_face_landmarks:
            raw = head_from_face(face_res.multi_face_landmarks[0].landmark)
            if head_s is None:
                head_s = raw
            else:  # 數值型欄位做平滑，眨眼與嘴巴保持較快反應
                for k in ("x", "y", "size", "yaw", "pitch", "roll"):
                    head_s[k] = head_s[k] * 0.6 + raw[k] * 0.4
                for k in ("mouth", "eye"):
                    head_s[k] = head_s[k] * 0.3 + raw[k] * 0.7
            head = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in head_s.items()}
            head["present"] = True
        else:
            head_s = None

        data["head"] = head
        await broadcast(data)
        await asyncio.sleep(0.005)


async def main():
    async with websockets.serve(handler, "localhost", 8765, origins=ALLOWED_ORIGINS):
        print("WebSocket 啟動：ws://localhost:8765（Ctrl+C 結束）")
        print("網頁按下「連接鏡頭追蹤」後才會開啟鏡頭")
        await tracking_loop()


if __name__ == "__main__":
    if "--list" in sys.argv:
        list_cameras()
    else:
        asyncio.run(main())
