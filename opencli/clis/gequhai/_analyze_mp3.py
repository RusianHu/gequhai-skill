"""Analyze MP3 file and output metadata as JSON."""
import sys
import os
import json


def _synchsafe_to_int(data):
    return (data[0] << 21) | (data[1] << 14) | (data[2] << 7) | data[3]


def _find_first_frame(data):
    offset = 0
    if data.startswith(b"ID3") and len(data) >= 10:
        offset = 10 + _synchsafe_to_int(data[6:10])

    for i in range(offset, max(offset, len(data) - 4)):
        if data[i] == 0xFF and (data[i + 1] & 0xE0) == 0xE0:
            header = int.from_bytes(data[i:i + 4], "big")
            version_id = (header >> 19) & 0b11
            layer_id = (header >> 17) & 0b11
            bitrate_index = (header >> 12) & 0b1111
            sample_rate_index = (header >> 10) & 0b11
            channel_mode = (header >> 6) & 0b11

            if version_id == 0b01 or layer_id != 0b01:
                continue
            if bitrate_index in (0, 15) or sample_rate_index == 3:
                continue

            bitrate_tables = {
                0b11: [None, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
                0b10: [None, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
                0b00: [None, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
            }
            sample_rate_tables = {
                0b11: [44100, 48000, 32000],
                0b10: [22050, 24000, 16000],
                0b00: [11025, 12000, 8000],
            }

            bitrate_kbps = bitrate_tables[version_id][bitrate_index]
            sample_rate = sample_rate_tables[version_id][sample_rate_index]
            if bitrate_kbps and sample_rate:
                return {
                    "bitrate": f"{bitrate_kbps}kbps",
                    "sample_rate": f"{sample_rate}Hz",
                    "channels": "mono" if channel_mode == 0b11 else "stereo",
                }
    return {}


def _fallback_result(filepath, error=None):
    size = os.path.getsize(filepath)
    with open(filepath, "rb") as f:
        data = f.read(256 * 1024)
    frame_info = _find_first_frame(data)
    bitrate = frame_info.get("bitrate", "")
    duration_sec = None
    if bitrate.endswith("kbps"):
        bitrate_bps = int(bitrate[:-4]) * 1000
        duration_sec = round(size * 8 / bitrate_bps)

    result = {
        "title": os.path.basename(filepath).replace(".mp3", ""),
        "artist": "Unknown",
        "album": "",
        "file_size": f"{size / 1024 / 1024:.2f} MB",
        **frame_info,
    }
    if duration_sec is not None:
        result["duration_sec"] = duration_sec
        result["duration"] = f"{duration_sec}s ({round(duration_sec / 60, 1)}min)"
    if error:
        result["note"] = error
    return result


filepath = sys.argv[1] if len(sys.argv) > 1 else ''
if not filepath or not os.path.exists(filepath):
    print(json.dumps({"error": "File not found"}))
    sys.exit(1)

try:
    from mutagen.mp3 import MP3
    audio = MP3(filepath)
    info = audio.info
    size = os.path.getsize(filepath)

    result = {
        "title": str(audio.get("TIT2", "")) or os.path.basename(filepath).replace(".mp3", ""),
        "artist": str(audio.get("TPE1", "")) or "Unknown",
        "album": str(audio.get("TALB", "")) or "",
        "duration_sec": round(info.length),
        "duration": f"{round(info.length)}s ({round(info.length/60, 1)}min)",
        "bitrate": f"{info.bitrate // 1000}kbps",
        "sample_rate": f"{info.sample_rate}Hz",
        "channels": "stereo" if info.channels == 2 else "mono",
        "file_size": f"{size / 1024 / 1024:.2f} MB",
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
except ImportError:
    print(json.dumps(_fallback_result(filepath, "mutagen not installed; used MP3 frame fallback"), ensure_ascii=False, indent=2))
except Exception as e:
    print(json.dumps(_fallback_result(filepath, str(e)), ensure_ascii=False, indent=2))
