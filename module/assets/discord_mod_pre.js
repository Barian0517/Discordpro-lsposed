(function () {
  "use strict";
  try {
    if (globalThis.__DC_MOD_PRE_INSTALLED) return;
    globalThis.__DC_MOD_PRE_INSTALLED = true;

    var captured = false;
    var desc = Object.getOwnPropertyDescriptor(globalThis, "__d");
    if (!desc || desc.configurable) {
      var backingD = globalThis.__d;
      Object.defineProperty(globalThis, "__d", {
        configurable: true,
        enumerable: true,
        get: function () {
          return backingD;
        },
        set: function (origD) {
          if (typeof origD !== "function" || captured) {
            backingD = origD;
            return;
          }
          backingD = function () {
            if (!captured) {
              captured = true;
              backingD = origD; // immediately restore for zero overhead on remaining 20k+ modules
              try {
                if (!globalThis.modules && typeof globalThis.__c === "function") {
                  var m = globalThis.__c();
                  if (m && typeof m === "object") {
                    globalThis.__dcModModules = m;
                  }
                }
              } catch (_) {}
            }
            return origD.apply(this, arguments);
          };
        },
      });
    }
  } catch (e) {}
})();
