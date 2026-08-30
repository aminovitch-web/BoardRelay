void import(browser.runtime.getURL("extension/contentMain.js")).catch((cause) => {
  console.error("[BoardRelay] Startup failed:", cause);
});
