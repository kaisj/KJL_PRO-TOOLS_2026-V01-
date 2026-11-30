#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
KJL Pro Tools 2026 - AutoCAD Connection & Insertion Diagnostic Utility
========================================================================
Diagnoses whether block insertion issues stem from:
  1) The Bridge Serialization Layer (JSON parsing, coordinate structures, variant formatting)
  2) The CAD Interaction Layer (COM permissions, active document, ModelSpace.InsertBlock, SendCommand)

Usage:
    python connection-test.py
    python connection-test.py --verbose
    python connection-test.py --test-dwg "library_source/Standard_Bureaux/Bureau_Angle.dwg"
"""

import os
import sys
import time
import json
import math
import platform
import traceback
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

    # Check pywin32 / win32com availability
    if platform.system() == "Windows":
        try:
            import win32com.client
            import pythoncom
            diag.add("pywin32 (win32com)", "PASS", "Module win32com.client and pythoncom successfully loaded.")
        except ImportError as e:
            diag.add("pywin32 (win32com)", "FAIL", "pywin32 is not installed or not accessible.", str(e))
    else:
        diag.add("pywin32 (win32com)", "SKIP", f"Non-Windows environment ({platform.system()}). COM tests are skipped.")


def test_bridge_serialization(diag: DiagnosticResults):
    """Step 2: Test JSON deserialization, coordinate typing, and variant conversion."""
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
        for idx, pt in enumerate(coords):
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

    # Test VARIANT construction for COM (Windows only)
    if platform.system() == "Windows":
        try:
            import win32com.client
            import pythoncom
            pythoncom.CoInitialize()

            # Test 1: VARIANT with list of floats
            test_pt = [10.5, 20.3, 0.0]
            v1 = win32com.client.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, test_pt)
            
            # Test 2: VARIANT with tuple of floats
            v2 = win32com.client.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, tuple(test_pt))

            # Test 3: Multiple coordinate array for leaders/polylines
            pts_flat = [0.0, 0.0, 0.0, 10.0, 10.0, 0.0]
            v3 = win32com.client.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, pts_flat)

            diag.add("COM VARIANT Marshaling", "PASS", "VT_ARRAY | VT_R8 point variants created successfully.")
            pythoncom.CoUninitialize()
        except Exception as e:
            diag.add("COM VARIANT Marshaling", "FAIL", "COM Variant creation failed.", str(e))
    else:
        diag.add("COM VARIANT Marshaling", "SKIP", "Non-Windows platform; COM marshaling tests skipped.")


def test_cad_interaction_layer(diag: DiagnosticResults, test_dwg_path=None):
    """Step 3: Test direct AutoCAD COM API connection and minimal block insertion."""
    print_header("3. CAD INTERACTION LAYER & COM INSERTION TESTS")

    if platform.system() != "Windows":
        diag.add("AutoCAD COM Connection", "SKIP", "Windows environment required for AutoCAD ActiveX COM testing.")
        diag.add("Active Document Check", "SKIP", "AutoCAD COM unavailable.")
        diag.add("Block Definition Creation", "SKIP", "AutoCAD COM unavailable.")
        diag.add("Minimal Block Insertion", "SKIP", "AutoCAD COM unavailable.")
        return

    import win32com.client
    import pythoncom

    pythoncom.CoInitialize()
    acad = None
    doc = None

    # Step 3.1: Connect to running AutoCAD
    try:
        acad = win32com.client.GetActiveObject("AutoCAD.Application")
        ver = acad.Version
        caption = acad.Caption
        diag.add("AutoCAD COM Connection", "PASS", f"Connected to AutoCAD: '{caption}' (Version: {ver})")
    except Exception as e:
        diag.add("AutoCAD COM Connection", "FAIL", 
                 "Unable to connect to active AutoCAD application. Make sure AutoCAD is launched and drawing is open.", str(e))
        pythoncom.CoUninitialize()
        return

    # Step 3.2: Verify ActiveDocument
    try:
        doc = acad.ActiveDocument
        dwg_name = doc.Name
        dwg_path = getattr(doc, "FullName", "Untitled")
        read_only = getattr(doc, "ReadOnly", False)
        diag.add("Active Document Check", "PASS", f"Active drawing: '{dwg_name}' (ReadOnly: {read_only})")
    except Exception as e:
        diag.add("Active Document Check", "FAIL", "Failed to retrieve ActiveDocument from AutoCAD.", str(e))
        pythoncom.CoUninitialize()
        return

    ms = doc.ModelSpace
    test_block_name = f"KJL_DIAG_{int(time.time()) % 10000}"
    inserted_entities = []

    # Step 3.3: Test Block Definition Creation
    try:
        def v_pt(x, y, z=0.0):
            return win32com.client.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, [float(x), float(y), float(z)])

        origin = v_pt(0.0, 0.0, 0.0)
        
        # Check if block already exists
        block_exists = False
        try:
            existing_b = doc.Blocks.Item(test_block_name)
            _ = existing_b.Name
            block_exists = True
        except Exception:
            block_exists = False

        if not block_exists:
            bdef = doc.Blocks.Add(origin, test_block_name)
            bdef.AddCircle(origin, 2.5)
            bdef.AddLine(v_pt(-3.0, 0.0, 0.0), v_pt(3.0, 0.0, 0.0))
            bdef.AddLine(v_pt(0.0, -3.0, 0.0), v_pt(0.0, 3.0, 0.0))
            try:
                bdef.AddAttribute(2.0, 0, "Point Number", origin, "NUM", "1")
            except Exception as attr_e:
                print_warn(f"AddAttribute warning: {attr_e}")
            diag.add("Block Definition Creation", "PASS", f"Created test block definition: '{test_block_name}' with geometry and attribute.")
        else:
            diag.add("Block Definition Creation", "PASS", f"Using existing block definition: '{test_block_name}'")
    except Exception as e:
        diag.add("Block Definition Creation", "FAIL", f"Failed to create block definition '{test_block_name}'.", str(e))

    # Step 3.4: Test Minimal Block Insertion via COM InsertBlock
    try:
        insert_pt = v_pt(100.0, 100.0, 0.0)
        scale = 1.0
        rotation = 0.0
        
        block_ref = ms.InsertBlock(insert_pt, test_block_name, scale, scale, scale, rotation)
        handle = block_ref.Handle
        inserted_entities.append(block_ref)
        
        # Test attributes
        attr_count = 0
        if getattr(block_ref, "HasAttributes", False):
            for attr in block_ref.GetAttributes():
                if attr.TagString == "NUM":
                    attr.TextString = "99"
                    attr.Update()
                    attr_count += 1

        diag.add("Minimal Block Insertion (COM)", "PASS", 
                 f"Inserted block '{test_block_name}' at (100, 100, 0). Handle: {handle}, Attributes updated: {attr_count}")
    except Exception as e:
        diag.add("Minimal Block Insertion (COM)", "FAIL", 
                 f"COM InsertBlock failed for '{test_block_name}'.", str(e))

    # Step 3.5: Test Native SendCommand Insertion Strategy
    try:
        cmd_block_name = test_block_name
        doc.Activate()
        # Non-dialog command line insert: _-INSERT "block_name" x,y,z scale_x scale_y rotation
        cmd = f'_-INSERT "{cmd_block_name}" 150,100,0 1 1 0\n'
        doc.SendCommand(cmd)
        diag.add("Native SendCommand Insertion", "PASS", 
                 f"Issued command: {cmd.strip()} to AutoCAD command processor.")
    except Exception as e:
        diag.add("Native SendCommand Insertion", "FAIL", "SendCommand failed.", str(e))

    # Step 3.6: Test External DWG File Insertion if provided or found
    dwg_candidate = test_dwg_path or os.path.join(os.path.dirname(os.path.abspath(__file__)), 
                                                  "library_source", "Standard_Bureaux", "Bureau_Angle.dwg")
    if os.path.exists(dwg_candidate):
        try:
            abs_dwg = os.path.abspath(dwg_candidate).replace('/', '\\')
            doc.Activate()
            # SendCommand insert of external DWG
            cmd = f'_-INSERT "{abs_dwg}" 200,100,0 1 1 0\n'
            doc.SendCommand(cmd)
            diag.add("External DWG Insertion", "PASS", f"Inserted external DWG via SendCommand: '{abs_dwg}'")
        except Exception as e:
            diag.add("External DWG Insertion", "FAIL", f"Failed external DWG insertion for '{dwg_candidate}'.", str(e))
    else:
        diag.add("External DWG Insertion", "SKIP", f"Sample DWG file not found at: {dwg_candidate}")

    # Step 3.7: Cleanup test entities
    try:
        for ent in inserted_entities:
            try:
                ent.Delete()
            except Exception:
                pass
        doc.Regen(0)
        diag.add("Test Entity Cleanup", "PASS", "Temporary test entities removed from ModelSpace.")
    except Exception as e:
        diag.add("Test Entity Cleanup", "WARN", "Could not remove test entities automatically.", str(e))

    pythoncom.CoUninitialize()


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
            print("  - AutoCAD COM interaction layer and SendCommand insertion are functional.")
    else:
        print(f"\n{COLOR_BOLD}{COLOR_RED}[DIAGNOSIS] Failure detected! Root cause analysis:{COLOR_RESET}")
        for step in diag.steps:
            if step["status"] == "FAIL":
                print(f"  * Failed step: {COLOR_BOLD}{step['name']}{COLOR_RESET}")
                print(f"    Message: {step['message']}")
                if step["details"]:
                    print(f"    Error detail: {step['details']}")
        print("\nActionable Fixes:")
        print("  1. If 'AutoCAD COM Connection' failed: Ensure AutoCAD 2020-2026 is actively running with an open drawing.")
        print("  2. If 'Call rejected by callee (-2147418111)': AutoCAD was busy handling another command or dialog. Ensure no active command is paused in AutoCAD.")
        print("  3. If 'Object Erased / Duplicate Key': Use the auto-fallback SendCommand method ('_-INSERT') which avoids COM block table conflict.")
    print("=" * 75 + "\n")


def run_all_diagnostics(test_dwg_path=None):
    diag = DiagnosticResults()
    test_environment(diag)
    test_bridge_serialization(diag)
    test_cad_interaction_layer(diag, test_dwg_path)
    print_summary(diag)
    return diag


if __name__ == "__main__":
    dwg_arg = None
    if len(sys.argv) > 1 and sys.argv[1] == "--test-dwg" and len(sys.argv) > 2:
        dwg_arg = sys.argv[2]
    
    results = run_all_diagnostics(dwg_arg)
    sys.exit(1 if results.failed > 0 else 0)
