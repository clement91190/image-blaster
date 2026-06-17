#!/usr/bin/env python3
"""Validate a CADBuildr Foundation script locally by building its DAG.

Runs a Foundation Python file the same way the browser Pyodide runtime does:
the script ends with ``show(model)``; we intercept ``show`` to capture the model,
then call ``show_dag(model)`` to confirm it produces a valid kernel DAG.

No kernel-api call and no broker connection are made here — DAG construction is
fully local and offline, so this is a free correctness gate before a part is
registered as an image-blaster CAD object.

Usage:
    python3 foundation_dag.py <foundation_file.py>

Prints a JSON summary to stdout on success; exits non-zero with a message on
stderr on failure.
"""
import builtins
import importlib.util
import json
import sys


def main(argv):
    if len(argv) != 2:
        print("usage: foundation_dag.py <foundation_file.py>", file=sys.stderr)
        return 2

    script_path = argv[1]

    try:
        import cadbuildr.foundation as foundation
        from cadbuildr.foundation.dag_utils import show_dag
    except Exception as error:  # noqa: BLE001
        print(f"Failed to import cadbuildr.foundation: {error}", file=sys.stderr)
        return 3

    captured = {}

    def _capture_show(model, *_args, **_kwargs):
        captured["model"] = model

    # Patch every name a Foundation script might resolve ``show`` through. The
    # script's ``from cadbuildr.foundation import show`` reads the attribute at
    # exec time (after this patch), so it picks up the capturing hook.
    foundation.show = _capture_show
    builtins.show = _capture_show
    try:
        import cadbuildr.foundation.dag_utils as dag_utils

        dag_utils.show = _capture_show
    except Exception:  # noqa: BLE001
        pass

    spec = importlib.util.spec_from_file_location("user_cad_model", script_path)
    if spec is None or spec.loader is None:
        print(f"Could not load Python file: {script_path}", file=sys.stderr)
        return 4

    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except Exception as error:  # noqa: BLE001
        print(f"Foundation script raised while executing: {error}", file=sys.stderr)
        return 5

    model = captured.get("model")
    if model is None:
        print(
            "Foundation script did not call show(model). End the file with a "
            "single show(<your part or assembly>) call so the DAG can be captured.",
            file=sys.stderr,
        )
        return 6

    try:
        dag = show_dag(model)
    except Exception as error:  # noqa: BLE001
        print(f"show_dag failed to build a DAG: {error}", file=sys.stderr)
        return 7

    root = dag.get("rootNodeId")
    nodes = dag.get("DAG") or {}
    types = dag.get("serializableNodes") or {}
    if not root or root not in nodes:
        print(
            f"DAG is malformed: rootNodeId={root!r} not present in DAG nodes.",
            file=sys.stderr,
        )
        return 8

    print(
        json.dumps(
            {
                "ok": True,
                "version": dag.get("version"),
                "rootNodeId": root,
                "nodeCount": len(nodes),
                "typeCount": len(types),
                "model": type(model).__name__,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
