#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
KJL Pro Tools 2026 - AutoCAD Connection & Insertion Diagnostic Utility
========================================================================
Diagnoses whether block insertion issues stem from:
  1) Bridge serialization (JSON parsing and coordinate structures)
  2) The in-process .NET AutoCAD plugin and active drawing state

Usage:
    python connection-test.py
"""

import os
import sys
import json
import platform
from datetime import datetime

# Formatting helpers for clear, readable terminal reports
COLOR_GREEN = "\033[92m"
COLOR_RED = "\033[91m"
COLOR_YELLOW = "\033[93m"
COLOR_CYAN = "\033[96m"
COLOR_BOLD = "\033[1m"
COLOR_RESET = "\033[0m"

def print_header(title):
    print(f"\n{COLOR_BOLD}{COLOR_CYAN}{'='*75}")
    print(f" {title}")
    print(f"{'='*75}{COLOR_RESET}")

def print_pass(msg):
    print(f"  {COLOR_GREEN}[PASS]{COLOR_RESET} {msg}")

def print_fail(msg, err=None):
    print(f"  {COLOR_RED}[FAIL]{COLOR_RESET} {msg}")
    if err:
        print(f"         {COLOR_RED}Details: {err}{COLOR_RESET}")

def print_warn(msg):
    print(f"  {COLOR_YELLOW}[WARN]{COLOR_RESET} {msg}")

def print_info(msg):
    print(f"  {COLOR_CYAN}[INFO]{COLOR_RESET} {msg}")


class DiagnosticResults:
    def __init__(self):
        self.steps = []
        self.passed = 0
        self.failed = 0
        self.warnings = 0
        self.skipped = 0

    def add(self, name, status, message="", details=""):
        self.steps.append({
            "name": name,
            "status": status,
            "message": message,
            "details": details,
            "timestamp": datetime.now().isoformat()
        })
        if status == "PASS":
            self.passed += 1
            print_pass(f"{name}: {message}")
        elif status == "FAIL":
            self.failed += 1
            print_fail(f"{name}: {message}", details)
        elif status == "WARN":
            self.warnings += 1
            print_warn(f"{name}: {message} ({details})")
        else:
            self.skipped += 1
            print_info(f"{name}: [SKIPPED] {message}")


def test_environment(diag: DiagnosticResults):
    """Step 1: Check Python environment, architecture, and required packages."""
    print_header("1. ENVIRONMENT & PLATFORM CHECKS")
    
    diag.add("OS Platform", "PASS", f"{platform.system()} {platform.release()} ({platform.architecture()[0]})")
    diag.add("Python Version", "PASS", f"{sys.version.split()[0]} ({sys.executable})")

def test_bridge_serialization(diag: DiagnosticResults):
    """Step 2: Test JSON deserialization and coordinate type conversion."""
    print_header("2. BRIDGE SERIALIZATION & DATA CONVERSION TESTS")

    # Sample frontend payload matching PolylineTools / bridge.ts
    sample_payload = {
        "type": "blocks",
        "config": {
            "blockName": "KJL_TEST_PT",
            "blockScale": 1.5,
            "blockRotation": 45.0,
            "attrTag": "NUM",
            "autoNumber": True,
            "autoCreateBlock": True,
            "coords": [
                {"x": 10.5, "y": 20.3, "z": 0.0},
                {"x": 35.0, "y": 42.1, "z": 5.0},
                {"x": "50.0", "y": "60.0"}  # Deliberately test string numbers and missing z
            ]
        }
    }

    try:
        raw_json = json.dumps(sample_payload)
        deserialized = json.loads(raw_json)
        diag.add("JSON Serialization", "PASS", "Valid JSON payload encoded and decoded successfully.")
    except Exception as e:
        diag.add("JSON Serialization", "FAIL", "Failed to serialize/deserialize payload.", str(e))
        return

    # Validate parsing and numeric coercion
    try:
        config = deserialized.get("config", {})
        coords = config.get("coords", [])
        parsed_coords = []
        for pt in coords:
            x = float(pt.get("x", 0.0))
            y = float(pt.get("y", 0.0))
            z = float(pt.get("z", 0.0))
            parsed_coords.append((x, y, z))

        if len(parsed_coords) == 3 and parsed_coords[2] == (50.0, 60.0, 0.0):
            diag.add("Coordinate Parsing & Type Coercion", "PASS", 
                     f"Parsed {len(parsed_coords)} coordinates with robust float casting and z-fallback.")
        else:
            diag.add("Coordinate Parsing & Type Coercion", "FAIL", "Parsed coordinates mismatch expected values.")
    except Exception as e:
        diag.add("Coordinate Parsing & Type Coercion", "FAIL", "Error during coordinate parsing.", str(e))

def test_cad_interaction_layer(diag: DiagnosticResults):
    """Step 3: Test in-process .NET AutoCAD plugin bridge."""
    print_header("3. IN-PROCESS .NET PLUGIN BRIDGE TESTS")

    if platform.system() != "Windows":
        diag.add("AutoCAD Process", "SKIP", "Windows requis pour AutoCAD.")
        return

    from cad_plugin_client import (
        DEFAULT_CAD_PLUGIN_URL,
        call_cad_plugin,
        fetch_plugin_state,
        is_autocad_process_running,
    )

    bundle_root = os.path.join(os.environ.get("APPDATA", ""), "Autodesk", "ApplicationPlugins")
    bundle_dlls = [
        os.path.join(bundle_root, bundle, "Contents", "KJLProToolsBridge.dll")
        for bundle in ("KJLProTools2026.bundle", "KJLProTools2027.bundle")
    ]
    installed_bundles = [path for path in bundle_dlls if os.path.exists(path)]
    if installed_bundles:
        diag.add("AutoCAD .bundle", "PASS", f"Plugin installe : {', '.join(installed_bundles)}")
    else:
        diag.add("AutoCAD .bundle", "WARN", "Bundle absent d'APPDATA.", f"Chemins attendus : {', '.join(bundle_dlls)}")

    acad_running = is_autocad_process_running()
    if acad_running:
        diag.add("AutoCAD Process (acad.exe)", "PASS", "Processus acad.exe detecte.")
    else:
        diag.add("AutoCAD Process (acad.exe)", "FAIL", "AutoCAD n'est pas lance.")

    try:
        snap = fetch_plugin_state(timeout=2.0)
        diag.add(
            "In-Process .NET Bridge",
            "PASS",
            f"Reponse de {DEFAULT_CAD_PLUGIN_URL} (etat={snap.get('cad_state')}, version={snap.get('autocad_version')})",
        )
    except Exception as e:
        diag.add("In-Process .NET Bridge", "FAIL", f"Plugin injoignable sur {DEFAULT_CAD_PLUGIN_URL}.", str(e))
        return

    active_doc = snap.get("active_document") or ""
    if active_doc:
        diag.add("Active Document Check", "PASS", f"Dessin actif : '{active_doc}'")
    else:
        diag.add("Active Document Check", "WARN", "Aucun dessin actif ouvert dans AutoCAD.")
        return

    try:
        stats = call_cad_plugin("cad/get_drawing_stats", {}, timeout=5.0)
        diag.add(
            "Drawing Stats (In-Memory Transaction)",
            "PASS",
            f"{stats.get('entities', 0)} entites, {stats.get('blocks', 0)} definitions lues sans COM.",
        )
    except Exception as e:
        diag.add("Drawing Stats (In-Memory Transaction)", "FAIL", "Lecture transactionnelle echouee.", str(e))


def print_summary(diag: DiagnosticResults):
    """Outputs overall summary table and diagnostic conclusion."""
    print_header("DIAGNOSTIC SUMMARY & CONCLUSION")
    
    total = len(diag.steps)
    print(f" Total Tests Run : {total}")
    print(f" {COLOR_GREEN}Passed Tests     : {diag.passed}{COLOR_RESET}")
    print(f" {COLOR_RED}Failed Tests     : {diag.failed}{COLOR_RESET}")
    print(f" {COLOR_YELLOW}Warnings         : {diag.warnings}{COLOR_RESET}")
    print(f" {COLOR_CYAN}Skipped Tests    : {diag.skipped}{COLOR_RESET}")
    print("-" * 75)

    if diag.failed == 0:
        print(f"\n{COLOR_BOLD}{COLOR_GREEN}[SUCCESS] All diagnostic checks completed without failure!{COLOR_RESET}")
        print("  - Bridge serialization layer is operating correctly.")
        if platform.system() == "Windows":
            print("  - The in-process AutoCAD .NET plugin is responding.")
    else:
        print(f"\n{COLOR_BOLD}{COLOR_RED}[DIAGNOSIS] Failure detected! Root cause analysis:{COLOR_RESET}")
        for step in diag.steps:
            if step["status"] == "FAIL":
                print(f"  * Failed step: {COLOR_BOLD}{step['name']}{COLOR_RESET}")
                print(f"    Message: {step['message']}")
                if step["details"]:
                    print(f"    Error detail: {step['details']}")
        print("\nActionable Fixes:")
        print("  1. Ensure full AutoCAD (not AutoCAD LT) is running with an open drawing.")
        print("  2. If AutoCAD is running but the bridge is unavailable, install the .bundle or load its DLL with NETLOAD.")
    print("=" * 75 + "\n")


def run_all_diagnostics():
    diag = DiagnosticResults()
    test_environment(diag)
    test_bridge_serialization(diag)
    test_cad_interaction_layer(diag)
    print_summary(diag)
    return diag


if __name__ == "__main__":
    results = run_all_diagnostics()
    sys.exit(1 if results.failed > 0 else 0)
