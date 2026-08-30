(function() {
  const logBox = document.getElementById("log-output");
  const statusBadge = document.getElementById("status-badge");
  const btnRun = document.getElementById("btn-run");
  const btnFetchWasm = document.getElementById("btn-fetch-wasm");

  function log(msg, type = "info") {
    const el = document.createElement("div");
    el.className = `log-${type}`;
    const timestamp = new Date().toISOString().substring(11, 23);
    el.textContent = `[${timestamp}] ${msg}`;
    logBox.appendChild(el);
    logBox.scrollTop = logBox.scrollHeight;
    console.log(`[Smoke Engine] [${type}] ${msg}`);
  }

  function setBadge(text, type) {
    statusBadge.textContent = text;
    statusBadge.className = `badge badge-${type}`;
  }

  function getExtensionApi() {
    return globalThis.browser || globalThis.chrome || null;
  }

  function resolveUrl(path) {
    const api = getExtensionApi();
    return api?.runtime?.getURL ? api.runtime.getURL(path) : new URL(path, window.location.href).href;
  }

  function buildWorkerBootstrapUrl(workerUrl, wasmUrl) {
    return `${workerUrl}#${encodeURIComponent(wasmUrl)}`;
  }

  async function testDirectWasmFetch() {
    const wasmUrl = resolveUrl("engine/stockfish-18-lite-single.wasm");
    log(`Testing direct WASM fetch from: ${wasmUrl}`, "info");
    try {
      const response = await fetch(wasmUrl, { credentials: "same-origin" });
      log(`WASM HTTP status: ${response.status} ${response.statusText}`, response.ok ? "info" : "error");
      const buffer = await response.arrayBuffer();
      log(`WASM fetch succeeded! Received ${buffer.byteLength} bytes (${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB)`, "success");
      log(`Compiling WebAssembly module from ArrayBuffer...`, "info");
      const module = await WebAssembly.compile(buffer);
      log(`WebAssembly compilation succeeded: Module ready!`, "success");
      return true;
    } catch (err) {
      log(`WASM fetch/compile failed: ${err.message}`, "error");
      if (err.stack) log(err.stack, "error");
      return false;
    }
  }

  async function runIsolationSmoke() {
    logBox.innerHTML = "";
    setBadge("RUNNING TEST A...", "running");
    log("=== STARTING STOCKFISH TEST A (Extension-Owned Context) ===", "info");

    const api = getExtensionApi();
    log(`Extension API available: ${api ? (globalThis.browser ? "browser (Firefox)" : "chrome") : "none"}`, "info");

    const workerUrl = resolveUrl("engine/stockfish-worker-host.js");
    const stockfishJsUrl = resolveUrl("engine/stockfish-18-lite-single.js");
    const wasmUrl = resolveUrl("engine/stockfish-18-lite-single.wasm");
    const workerBootstrapUrl = buildWorkerBootstrapUrl(workerUrl, wasmUrl);

    log(`Worker Host URL: ${workerUrl}`, "info");
    log(`Stockfish JS URL: ${stockfishJsUrl}`, "info");
    log(`WASM URL: ${wasmUrl}`, "info");
    log(`Worker Bootstrap URL: ${workerBootstrapUrl}`, "info");

    // 1. Test WASM fetch first
    const wasmOk = await testDirectWasmFetch();
    if (!wasmOk) {
      setBadge("TEST A FAILED: WASM UNAVAILABLE", "failure");
      return;
    }

    // 2. Instantiate Worker
    log(`Instantiating Web Worker at: ${workerBootstrapUrl}`, "info");
    let worker;
    try {
      worker = new Worker(workerBootstrapUrl);
      log("Worker constructor returned without throwing", "success");
    } catch (err) {
      log(`Worker constructor threw: ${err.message}`, "error");
      if (err.stack) log(err.stack, "error");
      setBadge("TEST A FAILED: WORKER CONSTRUCTOR ERROR", "failure");
      return;
    }

    return new Promise((resolve) => {
      let state = "waiting-host-ready";
      let isReadyReceived = false;
      let uciOkReceived = false;
      let bestMoveReceived = false;

      const timeoutHandle = setTimeout(() => {
        log(`Test timed out after 15s in state: ${state}`, "error");
        setBadge(`TEST A TIMEOUT (${state})`, "failure");
        worker.terminate();
        resolve(false);
      }, 15000);

      worker.onerror = function(event) {
        log(`Worker.onerror fired! message=${event.message} filename=${event.filename}:${event.lineno}`, "error");
        if (event.error) log(`Worker error: ${event.error.message}\n${event.error.stack}`, "error");
        clearTimeout(timeoutHandle);
        setBadge("TEST A FAILED: WORKER RUNTIME ERROR", "failure");
        worker.terminate();
        resolve(false);
      };

      worker.onmessage = function(event) {
        const data = event.data;

        // Structured diagnostic from worker host
        if (typeof data === "object" && data !== null) {
          if (data.type === "boardrelay-worker-status") {
            log(`[Worker Host] Status: phase=${data.phase} detail=${JSON.stringify(data)}`, "info");
            if (data.phase === "stockfish-script-imported") {
              log("Stockfish JS loaded inside worker! Sending 'uci' command...", "info");
              state = "waiting-uciok";
              worker.postMessage("uci");
            }
            return;
          }
          if (data.type === "boardrelay-worker-fetch") {
            log(`[Worker Host] Fetch: phase=${data.phase} requestUrl=${data.requestUrl} resolvedUrl=${data.resolvedUrl} status=${data.status ?? "pending"} message=${data.message ?? "none"}`, data.phase === "fetch-error" ? "error" : "info");
            return;
          }
          if (data.type === "boardrelay-worker-error") {
            log(`[Worker Host] Error: phase=${data.phase} message=${data.message}`, "error");
            if (data.stack) log(`Stack: ${data.stack}`, "error");
            clearTimeout(timeoutHandle);
            setBadge(`TEST A FAILED (${data.phase})`, "failure");
            worker.terminate();
            resolve(false);
            return;
          }
        }

        // Raw UCI line
        const line = String(data).trim();
        log(`<= Engine: "${line}"`, "info");

        if (line === "uciok") {
          uciOkReceived = true;
          log("Received 'uciok'! Sending 'isready' command...", "success");
          state = "waiting-readyok";
          worker.postMessage("isready");
          return;
        }

        if (line === "readyok") {
          isReadyReceived = true;
          log("Received 'readyok'! Sending position and 'go depth 1'...", "success");
          state = "analyzing";
          worker.postMessage("position fen rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1");
          worker.postMessage("go depth 1");
          return;
        }

        if (line.startsWith("bestmove ")) {
          bestMoveReceived = true;
          log(`Received bestmove! Engine analysis completed successfully: ${line}`, "success");
          clearTimeout(timeoutHandle);
          setBadge("TEST A: PASSED (100% WORKING)", "success");
          log("=== TEST A SUCCESSFUL: Engine + WASM + Worker are 100% operational in extension context! ===", "success");
          worker.terminate();
          resolve(true);
        }
      };
    });
  }

  btnRun.addEventListener("click", () => runIsolationSmoke());
  btnFetchWasm.addEventListener("click", () => testDirectWasmFetch());

  // Auto-run on load
  runIsolationSmoke();
})();
