# -*- coding: utf-8 -*-
"""Structured CAD bridge logger (OOP)."""
from __future__ import annotations

import json
import os
import threading
from datetime import datetime


class CADLogger:
    """
    Robust logging subsystem for all AutoCAD bridge API interactions.
    Maintains persistent logs and an in-memory circular buffer.
    """

    def __init__(self, log_dir: str, max_history: int = 300):
        self.log_dir = log_dir
        self.com_log_file = os.path.join(log_dir, "autocad_com.log")
        self.insert_log_file = os.path.join(log_dir, "cad_insertion.log")
        self.max_history = max_history
        self.history = []
        self.lock = threading.Lock()

    def log(self, level, layer, message, metadata=None, to_insertion_log=False):
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        thread_id = threading.get_ident()
        meta_str = ""
        if metadata:
            try:
                meta_str = " | " + json.dumps(metadata, default=str)
            except Exception:
                meta_str = f" | {str(metadata)}"
        line = f"[{timestamp}] [Thread-{thread_id}] [{level.upper()}] [{layer}] {message}{meta_str}\n"
        print(f"[{layer}][{level.upper()}] {message}")
        with self.lock:
            self.history.append({
                "timestamp": timestamp,
                "level": level.lower(),
                "layer": layer,
                "message": message,
                "metadata": metadata or {},
            })
            if len(self.history) > self.max_history:
                self.history.pop(0)
        try:
            with open(self.com_log_file, "a", encoding="utf-8") as f:
                f.write(line)
            if to_insertion_log:
                with open(self.insert_log_file, "a", encoding="utf-8") as f:
                    f.write(line)
        except Exception:
            pass

    def info(self, layer, msg, meta=None): self.log("INFO", layer, msg, meta)
    def call(self, layer, msg, meta=None): self.log("CALL", layer, msg, meta)
    def success(self, layer, msg, meta=None, insert=False): self.log("SUCCESS", layer, msg, meta, to_insertion_log=insert)
    def warn(self, layer, msg, meta=None): self.log("WARN", layer, msg, meta)
    def error(self, layer, msg, meta=None, insert=False): self.log("ERROR", layer, msg, meta, to_insertion_log=insert)
    def serialize(self, msg, meta=None): self.log("SERIALIZATION", "BRIDGE", msg, meta)

    def get_recent_logs(self, limit=100, level_filter=None):
        with self.lock:
            logs = list(self.history)
        if level_filter:
            logs = [l for l in logs if l.get("level") == level_filter.lower()]
        return logs[-limit:]

    def clear(self):
        with self.lock:
            self.history.clear()
        for fpath in [self.com_log_file, self.insert_log_file]:
            try:
                with open(fpath, "w", encoding="utf-8") as f:
                    f.write(f"--- LOG CLEARED AT {datetime.now().isoformat()} ---\n")
            except Exception:
                pass
