import json
import os
import shutil
import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SCREENSHOTS = ROOT / "screenshots"
SCREENSHOTS.mkdir(exist_ok=True)
USER_KB = ROOT / "data" / "user-knowledge.json"
RUNTIME_STATE = ROOT / "data" / "runtime-state.json"
PORT = int(os.environ.get("NEXA_TEST_PORT", "4174"))
BASE_URL = f"http://127.0.0.1:{PORT}"
EDGE = Path(
    os.environ.get(
        "BROWSER_PATH",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    )
)


def wait_for_server(timeout: float = 15.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(BASE_URL + "/api/health", timeout=1) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("NEXA server did not become ready in time")


def force_demo_mode() -> None:
    payload = json.dumps({"apiKey": ""}).encode("utf-8")
    request = urllib.request.Request(
        BASE_URL + "/api/config/model",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=5) as response:
        response.read()


def main() -> None:
    errors: list[str] = []
    had_user_kb = USER_KB.exists()
    had_runtime_state = RUNTIME_STATE.exists()
    runtime_state_backup = RUNTIME_STATE.read_bytes() if had_runtime_state else None
    env = os.environ.copy()
    env["PORT"] = str(PORT)
    server = subprocess.Popen(
        [shutil.which("node") or "node", "server.mjs"],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    def prepare(page, path: Path, wait_ms: int = 320, full_page: bool = True) -> None:
        page.wait_for_timeout(wait_ms)
        page.screenshot(path=path, full_page=full_page)

    try:
        wait_for_server()
        force_demo_mode()

        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                headless=True,
                executable_path=str(EDGE) if EDGE.exists() else None,
            )
            page = browser.new_page(viewport={"width": 1440, "height": 960}, device_scale_factor=1)
            page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
            page.on(
                "console",
                lambda message: errors.append(f"console: {message.text}") if message.type == "error" else None,
            )

            page.goto(BASE_URL, wait_until="networkidle")
            page.wait_for_selector(".dashboard-view")
            if page.locator(".skip-link").count() != 1:
                errors.append("missing skip-link")
            if page.locator("#appMain").count() != 1:
                errors.append("missing #appMain")
            prepare(page, SCREENSHOTS / "01-dashboard.png")

            page.keyboard.press("Control+K")
            page.wait_for_selector("#commandOverlay")
            page.locator("#commandInput").fill("知识库")
            page.wait_for_timeout(120)
            prepare(page, SCREENSHOTS / "11-command-palette.png", 160, False)
            page.keyboard.press("Escape")

            page.locator('[data-view="chat"]').first.click()
            page.wait_for_selector(".chat-view")
            page.locator(".welcome-suggestions button").first.click()
            page.locator(".send-button").click()
            page.wait_for_selector(".assistant-message:not(.pending-message)", timeout=15000)
            prepare(page, SCREENSHOTS / "02-agent-chat.png", 600)
            page.locator("#chatComposerInput").fill("请把下周建议按执行优先级重新排序")
            page.locator(".send-button").click()
            page.wait_for_function(
                "document.querySelectorAll('.assistant-message:not(.pending-message)').length >= 2",
                timeout=15000,
            )
            page.locator(".team-toggle").click()
            page.locator("#chatComposerInput").fill("分析竞品的机会和风险")
            page.locator(".send-button").click()
            page.wait_for_selector(".handoff-row", timeout=15000)
            page.wait_for_function(
                "document.querySelectorAll('.assistant-message:not(.pending-message)').length >= 3",
                timeout=15000,
            )

            page.locator('[data-view="workflow"]').first.click()
            page.wait_for_selector(".workflow-view")
            prepare(page, SCREENSHOTS / "03-workflow-builder.png", 360)
            page.locator('[data-action="generate-workflow"]').first.click()
            page.wait_for_timeout(400)
            page.locator('[data-action="run-workflow"]').click()
            page.wait_for_function(
                "document.querySelector('.inspector-log')?.textContent?.includes('工作流执行完成')",
                timeout=20000,
            )
            prepare(page, SCREENSHOTS / "04-workflow-complete.png", 300)

            page.locator('[data-view="tasks"]').first.click()
            page.wait_for_selector(".tasks-view")
            prepare(page, SCREENSHOTS / "05-task-center.png")

            page.locator('[data-view="knowledge"]').first.click()
            page.wait_for_selector(".knowledge-view")
            prepare(page, SCREENSHOTS / "06-knowledge-base.png")
            before_upload = page.locator(".doc-row").count()
            page.locator("#knowledgeFile").set_input_files(
                {
                    "name": "比赛演示知识.txt",
                    "mimeType": "text/plain",
                    "buffer": "NEXA Agent 知识库上传验收文件：所有回答应提供可追溯来源。".encode("utf-8"),
                }
            )
            page.wait_for_function(
                "() => { const el = Array.from(document.querySelectorAll('textarea')).find((node) => node.placeholder && node.placeholder.includes('粘贴真实业务')); return el && el.value.length > 10; }",
                timeout=8000,
            )
            page.locator('[data-action="ingest-knowledge"]').click()
            page.wait_for_function(
                "(before) => document.querySelectorAll('.doc-row').length > before",
                arg=before_upload,
                timeout=10000,
            )
            page.locator('[data-action="request-delete-knowledge"]').click()
            page.wait_for_selector(".doc-delete-confirm")
            page.locator('[data-action="confirm-delete-knowledge"]').click()
            page.wait_for_function(
                "(before) => document.querySelectorAll('.doc-row').length === before",
                arg=before_upload,
                timeout=10000,
            )

            page.locator('[data-view="tools"]').first.click()
            page.wait_for_selector(".tools-view")
            page.wait_for_selector(".tool-policy-card", timeout=8000)
            if page.locator(".tool-policy-card").count() < 7:
                errors.append("tool policy matrix did not render 7 policies")
            page.locator('[data-action="toggle-tool"]').first.click()
            prepare(page, SCREENSHOTS / "07-tool-connections.png", 260)

            page.locator('[data-view="runs"]').first.click()
            page.wait_for_selector(".runs-view")
            page.wait_for_selector(".run-origin.server", timeout=8000)
            page.locator('[data-action="toggle-run"]').first.click()
            prepare(page, SCREENSHOTS / "08-run-observability.png", 260)

            for view, selector in [
                ("raglab", ".raglab-view"),
                ("multimodal", ".multimodal-view"),
                ("safety", ".safety-view"),
                ("mcp", ".mcp-view"),
                ("value", ".value-view"),
            ]:
                page.locator(f'[data-view="{view}"]').first.click()
                page.wait_for_selector(selector, timeout=10000)

            page.locator('[data-view="raglab"]').first.click()
            page.wait_for_selector(".raglab-view")
            page.wait_for_selector(".rag-strategy-card", timeout=10000)
            page.wait_for_selector(".rag-confidence-banner", timeout=10000)
            if page.locator(".rag-strategy-card").count() < 4:
                errors.append("RAG strategy comparison did not render")
            prepare(page, SCREENSHOTS / "12-rag-lab-v2.png", 320)

            page.locator('[data-view="mcp"]').first.click()
            page.wait_for_selector(".mcp-view")
            page.locator(".mcp-method-chip").first.click()
            page.wait_for_function(
                "() => document.querySelector('.mcp-console-output pre')?.textContent?.includes('jsonrpc')",
                timeout=8000,
            )

            page.locator("#themeToggle").click()
            page.locator("#themeToggle").click()
            theme = page.evaluate("document.documentElement.dataset.theme")
            if theme != "high-contrast":
                errors.append(f"theme cycle broken: {theme}")
            page.locator("#themeToggle").click()
            if page.evaluate("document.documentElement.dataset.theme") != "light":
                errors.append("theme cycle did not return to light")

            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(BASE_URL + "/#dashboard", wait_until="networkidle")
            page.wait_for_selector(".dashboard-view")
            prepare(page, SCREENSHOTS / "09-mobile-dashboard.png")
            page.locator("#mobileMenu").click()
            page.wait_for_selector(".sidebar.open")
            prepare(page, SCREENSHOTS / "10-mobile-navigation.png", 240, False)

            body_width = page.evaluate("document.body.scrollWidth")
            viewport_width = page.evaluate("window.innerWidth")
            if body_width > viewport_width + 2:
                errors.append(f"horizontal overflow: body={body_width}, viewport={viewport_width}")

            browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()
        if had_runtime_state and runtime_state_backup is not None:
            RUNTIME_STATE.write_bytes(runtime_state_backup)
        elif not had_runtime_state and RUNTIME_STATE.exists():
            RUNTIME_STATE.unlink()
        if not had_user_kb and USER_KB.exists():
            USER_KB.unlink()
            try:
                USER_KB.parent.rmdir()
            except OSError:
                pass

    if errors:
        print("\n".join(errors))
        raise SystemExit(1)
    print(f"Visual smoke test passed. Screenshots: {SCREENSHOTS}")


if __name__ == "__main__":
    main()
