// BoardRelay Stockfish Worker Host
// Provides structured diagnostics, error isolation, and UCI message routing.
(function() {
  function postDiagnostic(type, data) {
    try {
      self.postMessage(Object.assign({
        type: type,
        timestamp: Date.now(),
      }, data));
    } catch (e) {
      console.error("[BoardRelay Worker Host] postDiagnostic failed:", e);
    }
  }

  function resolveDiagnosticUrl(input) {
    try {
      if (typeof input === "string") {
        return new URL(input, self.location.href).href;
      }
      if (input && typeof input.url === "string") {
        return new URL(input.url, self.location.href).href;
      }
    } catch (_) {
      // Keep diagnostics best-effort only.
    }
    return null;
  }

  function readConfiguredWasmUrl() {
    var rawHash = self.location.hash ? self.location.hash.slice(1) : "";
    if (!rawHash) return null;
    var encodedUrl = rawHash.split(",")[0];
    if (!encodedUrl) return null;
    try {
      return decodeURIComponent(encodedUrl);
    } catch (_) {
      return null;
    }
  }

  postDiagnostic("boardrelay-worker-status", {
    phase: "worker-bootstrapped",
    href: self.location.href,
    origin: self.location.origin,
    pathname: self.location.pathname,
    hash: self.location.hash,
  });

  self.onerror = function(message, source, lineno, colno, error) {
    postDiagnostic("boardrelay-worker-error", {
      phase: "worker-uncaught-error",
      message: String(message || (error && error.message) || "unknown worker error"),
      source: source,
      lineno: lineno,
      colno: colno,
      stack: error && error.stack ? error.stack : undefined,
    });
  };

  self.onunhandledrejection = function(event) {
    var reason = event && event.reason;
    postDiagnostic("boardrelay-worker-error", {
      phase: "worker-unhandled-rejection",
      message: String((reason && reason.message) || reason || "unhandled promise rejection"),
      stack: reason && reason.stack ? reason.stack : undefined,
    });
  };

  var baseUrl = self.location.href.split("#")[0].split("?")[0];
  var stockfishJsUrl = baseUrl.substring(0, baseUrl.lastIndexOf("/") + 1) + "stockfish-18-lite-single.js";
  var fallbackWasmUrl = baseUrl.substring(0, baseUrl.lastIndexOf("/") + 1) + "stockfish-18-lite-single.wasm";
  var configuredWasmUrl = readConfiguredWasmUrl();
  var wasmUrl = configuredWasmUrl || fallbackWasmUrl;

  if (typeof self.fetch === "function") {
    var nativeFetch = self.fetch.bind(self);
    self.fetch = function(input, init) {
      var requestUrl = typeof input === "string"
        ? input
        : (input && typeof input.url === "string" ? input.url : String(input));
      var resolvedUrl = resolveDiagnosticUrl(input);
      var method = init && init.method
        ? init.method
        : (input && typeof input.method === "string" ? input.method : "GET");
      var mode = init && init.mode !== undefined
        ? init.mode
        : (input && input.mode !== undefined ? input.mode : null);
      var credentials = init && init.credentials !== undefined
        ? init.credentials
        : (input && input.credentials !== undefined ? input.credentials : null);

      postDiagnostic("boardrelay-worker-fetch", {
        phase: "fetch-start",
        requestUrl: requestUrl,
        resolvedUrl: resolvedUrl,
        method: method,
        mode: mode,
        credentials: credentials,
      });

      return nativeFetch(input, init).then(function(response) {
        postDiagnostic("boardrelay-worker-fetch", {
          phase: "fetch-success",
          requestUrl: requestUrl,
          resolvedUrl: resolvedUrl,
          method: method,
          mode: mode,
          credentials: credentials,
          ok: response.ok,
          status: response.status,
          statusText: response.statusText,
          responseUrl: response.url || resolvedUrl,
        });
        return response;
      }).catch(function(error) {
        postDiagnostic("boardrelay-worker-fetch", {
          phase: "fetch-error",
          requestUrl: requestUrl,
          resolvedUrl: resolvedUrl,
          method: method,
          mode: mode,
          credentials: credentials,
          message: error && error.message ? error.message : String(error),
          stack: error && error.stack ? error.stack : undefined,
        });
        throw error;
      });
    };
  }

  postDiagnostic("boardrelay-worker-status", {
    phase: "importing-stockfish-script",
    stockfishJsUrl: stockfishJsUrl,
    wasmUrl: wasmUrl,
    configuredWasmUrl: configuredWasmUrl,
    fallbackWasmUrl: fallbackWasmUrl,
  });

  try {
    importScripts(stockfishJsUrl);
    postDiagnostic("boardrelay-worker-status", {
      phase: "stockfish-script-imported",
    });
  } catch (err) {
    postDiagnostic("boardrelay-worker-error", {
      phase: "import-scripts-failed",
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
      url: stockfishJsUrl,
    });
  }
})();
