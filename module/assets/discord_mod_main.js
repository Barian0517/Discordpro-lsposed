(function () {
  "use strict";

  var CFG = globalThis.__DC_MOD_CONFIG || {
    antiRecall: true,
    pinCollapse: true,
    forceMutuals: true,
    blockedWarn: true,
    publicMsgScan: true,
    accountSwitcher: true,
    debugLog: true,
  };
  if (CFG.forceMutuals === undefined) CFG.forceMutuals = true;
  if (CFG.blockedWarn === undefined) CFG.blockedWarn = true;
  if (CFG.publicMsgScan === undefined) CFG.publicMsgScan = true;
  if (CFG.accountSwitcher === undefined) CFG.accountSwitcher = true;
  if (CFG.translateEnabled === undefined) CFG.translateEnabled = true;
  if (!CFG.translateMode) CFG.translateMode = "manual";
  if (!CFG.translateTargetLang) CFG.translateTargetLang = "zh-TW";
  if (!CFG.translateProvider) CFG.translateProvider = "google";

  if (globalThis.__DC_MOD_MAIN_INSTALLED) return;
  globalThis.__DC_MOD_MAIN_INSTALLED = true;

  function log(msg) {
    if (!CFG.debugLog) return;
    try {
      console.log("[DiscordMod] " + msg);
    } catch (_) {}
  }

  function warn(msg) {
    try {
      console.warn("[DiscordMod] " + msg);
    } catch (_) {}
  }

  log("Main script starting (antiRecall=" + CFG.antiRecall + ", pinCollapse=" + CFG.pinCollapse + ")");

  // =========================================================================
  // 1. Metro Module Finder (safe, works with Hermes & Revenge)
  // =========================================================================
  function getMetroModules() {
    if (globalThis.modules && typeof globalThis.modules === "object") {
      return globalThis.modules;
    }
    if (globalThis.__dcModModules && typeof globalThis.__dcModModules === "object") {
      return globalThis.__dcModModules;
    }
    if (globalThis.__r && typeof globalThis.__r.getModules === "function") {
      return globalThis.__r.getModules();
    }
    if (globalThis.__r && globalThis.__r.c && typeof globalThis.__r.c === "object") {
      return globalThis.__r.c;
    }
    return null;
  }

  function iterateInitializedExports(callback) {
    var mods = getMetroModules();
    if (!mods) return;
    if (typeof mods.forEach === "function" && typeof mods.get === "function") {
      var stopped = false;
      mods.forEach(function (m, id) {
        if (stopped) return;
        if (!m || !m.isInitialized || !m.publicModule) return;
        var exp = m.publicModule.exports;
        if (!exp || (typeof exp !== "object" && typeof exp !== "function")) return;
        if (callback(exp, id, m) === true) stopped = true;
      });
      return;
    }
    var keys = Object.keys(mods);
    for (var i = 0; i < keys.length; i++) {
      var id = keys[i];
      var m = mods[id];
      if (!m || !m.isInitialized || !m.publicModule) continue;
      var exp = m.publicModule.exports;
      if (!exp || (typeof exp !== "object" && typeof exp !== "function")) continue;
      if (callback(exp, id, m) === true) return;
    }
  }

  function isWildcardProxy(obj) {
    try {
      return (
        "__dc_mod_proxy_trap_check__" in obj ||
        typeof obj["__dc_mod_proxy_trap_check__"] !== "undefined"
      );
    } catch (_) {
      return true;
    }
  }

  function hasAllProps(obj, props) {
    if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return false;
    if (isWildcardProxy(obj)) return false;
    for (var i = 0; i < props.length; i++) {
      var p = props[i];
      if (!(p in obj)) return false;
      // Reject proxy/stub objects that don't actually own or inherit the property on a real prototype
      if (typeof obj[p] === "undefined") return false;
    }
    return true;
  }

  function findByProps() {
    var props = Array.prototype.slice.call(arguments);
    var found = null;
    iterateInitializedExports(function (exp) {
      if (hasAllProps(exp, props)) {
        found = exp;
        return true;
      }
      if (exp.default && hasAllProps(exp.default, props)) {
        found = exp.default;
        return true;
      }
      if (typeof exp === "object") {
        var ks = Object.keys(exp);
        if (ks.length <= 20) {
          for (var i = 0; i < ks.length; i++) {
            var k = ks[i];
            if (k === "default") continue;
            var v = exp[k];
            if (hasAllProps(v, props)) {
              found = v;
              return true;
            }
          }
        }
      }
      return false;
    });
    return found;
  }

  function findByStoreName(storeName) {
    var found = null;
    iterateInitializedExports(function (exp) {
      try {
        if (typeof exp.getName === "function" && exp.getName() === storeName) {
          found = exp;
          return true;
        }
        if (exp.default && typeof exp.default.getName === "function" && exp.default.getName() === storeName) {
          found = exp.default;
          return true;
        }
        if (typeof exp === "object") {
          var ks = Object.keys(exp);
          if (ks.length <= 12) {
            for (var i = 0; i < ks.length; i++) {
              var v = exp[ks[i]];
              if (v && typeof v === "object" && typeof v.getName === "function" && v.getName() === storeName) {
                found = v;
                return true;
              }
            }
          }
        }
      } catch (_) {}
      return false;
    });
    return found;
  }

  function findModuleWithExport(predicate) {
    var result = null;
    iterateInitializedExports(function (exp, id) {
      try {
        var matchKey = predicate(exp, id);
        if (matchKey) {
          result = { exports: exp, key: matchKey, id: id };
          return true;
        }
      } catch (_) {}
      return false;
    });
    return result;
  }

  function findComponentByName(name) {
    var result = null;
    iterateInitializedExports(function (exp, id) {
      try {
        var checkVal = function (holder, key) {
          var v = holder[key];
          if (!v) return false;
          if (typeof v === "function" && (v.displayName === name || v.name === name)) {
            result = { target: holder, key: key, id: id, kind: "fn" };
            return true;
          }
          if (typeof v === "object" && typeof v.type === "function") {
            if (v.displayName === name || v.type.displayName === name || v.type.name === name) {
              result = { target: v, key: "type", id: id, kind: "memo" };
              return true;
            }
          }
          if (typeof v === "object" && typeof v.render === "function") {
            if (v.displayName === name || v.render.displayName === name || v.render.name === name) {
              result = { target: v, key: "render", id: id, kind: "forwardRef" };
              return true;
            }
          }
          return false;
        };
        if ("default" in exp && checkVal(exp, "default")) return true;
        if (typeof exp === "object") {
          var ks = Object.keys(exp);
          for (var i = 0; i < ks.length; i++) {
            if (ks[i] !== "default" && checkVal(exp, ks[i])) return true;
          }
        }
      } catch (_) {}
      return false;
    });
    return result;
  }

  function findByDisplayNameOrFnName(name) {
    return findModuleWithExport(function (exp) {
      if (
        exp.default &&
        typeof exp.default === "function" &&
        (exp.default.displayName === name || exp.default.name === name)
      ) {
        return "default";
      }
      if (typeof exp === "object") {
        var keys = Object.keys(exp);
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          var v = exp[k];
          if (k === name && typeof v === "function") return k;
          if (typeof v === "function" && (v.displayName === name || v.name === name)) return k;
        }
      }
      return null;
    });
  }

  // =========================================================================
  // 2. Persistent State (Pinned Guilds & Collapse State)
  // =========================================================================
  var STORAGE_KEY_PINNED = "__dc_mod_v1_pinned_guilds";
  var STORAGE_KEY_COLLAPSED = "__dc_mod_v1_unpinned_collapsed";

  var INIT_STORE =
    globalThis.__DC_MOD_INITIAL_STORE && typeof globalThis.__DC_MOD_INITIAL_STORE === "object"
      ? globalThis.__DC_MOD_INITIAL_STORE
      : {};
  var pushMsgCache =
    globalThis.__DC_MOD_PUSH_CACHE && typeof globalThis.__DC_MOD_PUSH_CACHE === "object"
      ? globalThis.__DC_MOD_PUSH_CACHE
      : Object.create(null);
  var pushCacheDirty = false;

  var perAccountStore =
    INIT_STORE.perAccount && typeof INIT_STORE.perAccount === "object"
      ? INIT_STORE.perAccount
      : Object.create(null);

  // Legacy data waiting to be migrated once current user ID is known (non-destructive!)
  var legacyData = {
    migrated: !!(INIT_STORE.perAccount && Object.keys(INIT_STORE.perAccount).length > 0),
    pinnedGuildIds: Array.isArray(INIT_STORE.pinnedGuildIds) ? INIT_STORE.pinnedGuildIds.map(String) : [],
    unpinnedCollapsed: !!INIT_STORE.unpinnedCollapsed,
    localGuildsCache:
      INIT_STORE.localGuildsCache && typeof INIT_STORE.localGuildsCache === "object"
        ? INIT_STORE.localGuildsCache
        : Object.create(null),
  };

  function getActiveUserId() {
    try {
      var us = findByStoreName("UserStore") || findByProps("getCurrentUser", "getUser");
      var me = us && typeof us.getCurrentUser === "function" ? us.getCurrentUser() : null;
      if (me && me.id) return String(me.id);
    } catch (_) {}
    return "__default__";
  }

  function getAccountBucket(uid) {
    var key = uid || getActiveUserId();
    if (!perAccountStore[key] || typeof perAccountStore[key] !== "object") {
      if (key !== "__default__" && !legacyData.migrated) {
        legacyData.migrated = true;
        perAccountStore[key] = {
          pinnedGuildIds: legacyData.pinnedGuildIds.slice(),
          unpinnedCollapsed: !!legacyData.unpinnedCollapsed,
          localGuildsCache: Object.assign(Object.create(null), legacyData.localGuildsCache),
        };
      } else {
        perAccountStore[key] = {
          pinnedGuildIds: [],
          unpinnedCollapsed: false,
          localGuildsCache: Object.create(null),
        };
      }
    }
    var b = perAccountStore[key];
    if (!Array.isArray(b.pinnedGuildIds)) b.pinnedGuildIds = [];
    if (!b.localGuildsCache || typeof b.localGuildsCache !== "object") {
      b.localGuildsCache = Object.create(null);
    }
    if (!b.deletedMessages || typeof b.deletedMessages !== "object") {
      b.deletedMessages = Object.create(null);
    }
    return b;
  }

  var state = {
    get pinnedGuildIds() {
      return getAccountBucket().pinnedGuildIds;
    },
    set pinnedGuildIds(val) {
      getAccountBucket().pinnedGuildIds = Array.isArray(val) ? val.map(String) : [];
    },
    get unpinnedCollapsed() {
      return !!getAccountBucket().unpinnedCollapsed;
    },
    set unpinnedCollapsed(val) {
      getAccountBucket().unpinnedCollapsed = !!val;
    },
    version: 0,
    loaded: true,
    listeners: new Set(),
  };

  function persistAllToNativeFile(syncModuleApp) {
    try {
      var RN = findByProps("View", "Text", "Linking");
      var Linking = RN && RN.Linking;
      if (!Linking || typeof Linking.openURL !== "function") return;
      // Ensure legacy data is migrated into active account bucket before saving
      getAccountBucket();
      var storeObj = {
        perAccount: perAccountStore,
        accounts: typeof accountState !== "undefined" && Array.isArray(accountState.accounts)
          ? accountState.accounts
          : [],
        foundIds: globalThis.__DC_MOD_FOUND_IDS || INIT_STORE.foundIds || {},
      };
      if (!legacyData.migrated) {
        storeObj.pinnedGuildIds = legacyData.pinnedGuildIds;
        storeObj.unpinnedCollapsed = legacyData.unpinnedCollapsed;
        storeObj.localGuildsCache = legacyData.localGuildsCache;
      }
      var payload = {
        storeJson: JSON.stringify(storeObj),
      };
      if (pushCacheDirty) {
        payload.pushCacheJson = JSON.stringify(pushMsgCache);
        pushCacheDirty = false;
      }
      if (syncModuleApp) {
        var cur = typeof getCurrentAccountInfo === "function" ? getCurrentAccountInfo() : null;
        if (cur) payload.currentAccountJson = JSON.stringify(cur);
        if (storeObj.accounts.length > 0) payload.accountsJson = JSON.stringify(storeObj.accounts);
      }
      var url = "dcmod://sync/" + encodeURIComponent(JSON.stringify(payload));
      Linking.openURL(url).catch(function () {});
    } catch (_) {}
  }

  function getStorageBackend() {
    try {
      var rn = findByProps("NativeModules", "View", "Text");
      var nm = rn && rn.NativeModules;
      if (nm && nm.MMKVManager && typeof nm.MMKVManager.getItem === "function") {
        return {
          get: function (k) {
            return nm.MMKVManager.getItem(k);
          },
          set: function (k, v) {
            return nm.MMKVManager.setItem(k, String(v));
          },
        };
      }
      var kv = findByProps("get", "set", "remove");
      if (kv && typeof kv.get === "function" && typeof kv.set === "function") {
        return {
          get: function (k) {
            return kv.get(k);
          },
          set: function (k, v) {
            return kv.set(k, String(v));
          },
        };
      }
    } catch (_) {}
    return null;
  }

  function loadPersistedState() {
    if (state.loaded) return;
    var backend = getStorageBackend();
    if (!backend) return;
    state.loaded = true;
    try {
      var p1 = backend.get(STORAGE_KEY_PINNED);
      if (p1 && typeof p1.then === "function") {
        p1.then(function (raw) {
          if (raw) {
            var arr = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (Array.isArray(arr)) {
              state.pinnedGuildIds = arr.map(String);
              log("Loaded pinned guilds: " + state.pinnedGuildIds.length);
              notifyStateChanged();
            }
          }
        }).catch(function () {});
      } else if (typeof p1 === "string" && p1) {
        var arr = JSON.parse(p1);
        if (Array.isArray(arr)) state.pinnedGuildIds = arr.map(String);
      }

      var p2 = backend.get(STORAGE_KEY_COLLAPSED);
      if (p2 && typeof p2.then === "function") {
        p2.then(function (raw) {
          if (raw === "true" || raw === "1" || raw === true) {
            state.unpinnedCollapsed = true;
            log("Loaded collapsed state: true");
            notifyStateChanged();
          }
        }).catch(function () {});
      } else if (p2 === "true" || p2 === "1" || p2 === true) {
        state.unpinnedCollapsed = true;
      }
    } catch (e) {
      warn("loadPersistedState error: " + e);
    }
  }

  function savePersistedState() {
    persistAllToNativeFile(false);
    var backend = getStorageBackend();
    if (!backend) return;
    try {
      backend.set(STORAGE_KEY_PINNED, JSON.stringify(state.pinnedGuildIds));
      backend.set(STORAGE_KEY_COLLAPSED, state.unpinnedCollapsed ? "true" : "false");
    } catch (e) {
      warn("savePersistedState error: " + e);
    }
  }

  function notifyStateChanged() {
    state.version++;
    try {
      var sgs = findByStoreName("SortedGuildStore") || findByProps("getGuildsTree", "getFlattenedGuildIds");
      if (sgs && typeof sgs.emitChange === "function") {
        sgs.emitChange();
      }
    } catch (_) {}
    state.listeners.forEach(function (fn) {
      try {
        fn();
      } catch (_) {}
    });
  }

  function isGuildPinned(guildId) {
    return state.pinnedGuildIds.indexOf(String(guildId)) !== -1;
  }

  function togglePinGuild(guildId) {
    var id = String(guildId);
    var idx = state.pinnedGuildIds.indexOf(id);
    if (idx !== -1) {
      state.pinnedGuildIds.splice(idx, 1);
      log("Unpinned guild: " + id);
    } else {
      state.pinnedGuildIds.unshift(id);
      log("Pinned guild: " + id);
    }
    savePersistedState();
    notifyStateChanged();
  }

  function toggleCollapseUnpinned() {
    state.unpinnedCollapsed = !state.unpinnedCollapsed;
    log("Toggled unpinnedCollapsed -> " + state.unpinnedCollapsed);
    savePersistedState();
    notifyStateChanged();
  }

  // =========================================================================
  // 3. Feature 1: Anti-Recall (防撤回)
  // =========================================================================
  var deletedMessageIds = new Set();
  var deletedPersistTimer = null;

  function hydrateDeletedIdsFromStore() {
    try {
      var uids = Object.keys(perAccountStore);
      for (var i = 0; i < uids.length; i++) {
        var dm = perAccountStore[uids[i]] && perAccountStore[uids[i]].deletedMessages;
        if (!dm || typeof dm !== "object") continue;
        var chs = Object.keys(dm);
        for (var j = 0; j < chs.length; j++) {
          var chMap = dm[chs[j]];
          if (!chMap || typeof chMap !== "object") continue;
          var mids = Object.keys(chMap);
          for (var k = 0; k < mids.length; k++) {
            deletedMessageIds.add(String(mids[k]));
          }
        }
      }
    } catch (_) {}
  }
  hydrateDeletedIdsFromStore();

  function compareSnowflakes(a, b) {
    var sa = String(a || "");
    var sb = String(b || "");
    if (sa.length !== sb.length) return sa.length - sb.length;
    if (sa === sb) return 0;
    return sa < sb ? -1 : 1;
  }

  function saveDeletedMessageSnapshot(chId, payload) {
    if (!chId || !payload || !payload.id) return;
    try {
      var bucket = getAccountBucket();
      var dm = bucket.deletedMessages;
      if (!dm[chId] || typeof dm[chId] !== "object") {
        dm[chId] = Object.create(null);
      }
      var copy = Object.assign({}, payload, { _dcDeletedAt: Date.now() });
      dm[chId][String(payload.id)] = copy;
      deletedMessageIds.add(String(payload.id));

      // Cap total stored deleted messages per account to 150 (evict oldest)
      var allEntries = [];
      var chKeys = Object.keys(dm);
      for (var i = 0; i < chKeys.length; i++) {
        var cmap = dm[chKeys[i]];
        if (!cmap || typeof cmap !== "object") continue;
        var mKeys = Object.keys(cmap);
        for (var j = 0; j < mKeys.length; j++) {
          var item = cmap[mKeys[j]];
          allEntries.push({ ch: chKeys[i], id: mKeys[j], ts: (item && item._dcDeletedAt) || 0 });
        }
      }
      if (allEntries.length > 150) {
        allEntries.sort(function (x, y) {
          return x.ts - y.ts;
        });
        var toRemove = allEntries.length - 150;
        for (var r = 0; r < toRemove; r++) {
          var e = allEntries[r];
          if (dm[e.ch]) {
            delete dm[e.ch][e.id];
            if (Object.keys(dm[e.ch]).length === 0) delete dm[e.ch];
          }
        }
      }

      if (deletedPersistTimer) clearTimeout(deletedPersistTimer);
      deletedPersistTimer = setTimeout(function () {
        deletedPersistTimer = null;
        persistAllToNativeFile(false);
      }, 350);
    } catch (_) {}
  }

  function injectSavedDeletedMessages(event) {
    try {
      if (!event || !Array.isArray(event.messages)) return;
      var chId = event.channelId || event.channel_id;
      if (!chId) return;
      var sch = String(chId);
      var bucket = getAccountBucket();
      var chMap = bucket.deletedMessages && bucket.deletedMessages[sch];
      var hasPushForCh = !!(pushMsgCache && pushMsgCache[sch] && Object.keys(pushMsgCache[sch]).length > 0);
      var savedIds = chMap && typeof chMap === "object" ? Object.keys(chMap) : [];
      if (savedIds.length === 0 && !hasPushForCh) return;

      var existingIds = new Set();
      var oldestId = null;
      var newestId = null;
      for (var i = 0; i < event.messages.length; i++) {
        var m = event.messages[i];
        if (!m || !m.id) continue;
        var sid = String(m.id);
        existingIds.add(sid);
        if (!oldestId || compareSnowflakes(sid, oldestId) < 0) oldestId = sid;
        if (!newestId || compareSnowflakes(sid, newestId) > 0) newestId = sid;
      }

      var descending = true;
      if (event.messages.length >= 2 && event.messages[0] && event.messages[event.messages.length - 1]) {
        descending =
          compareSnowflakes(event.messages[0].id, event.messages[event.messages.length - 1].id) >= 0;
      }

      var isLatestPage = !event.isBefore && !event.isAfter;

      // Offline Push Anti-Recall: on authoritative server load (LOAD_MESSAGES_SUCCESS),
      // any message captured via FCM push while Discord was closed that is missing from
      // the server's response within this page's range was deleted while offline!
      if (event.type === "LOAD_MESSAGES_SUCCESS" && pushMsgCache && pushMsgCache[sch]) {
        var pushCh = pushMsgCache[sch];
        var pushIds = Object.keys(pushCh);
        for (var p = 0; p < pushIds.length; p++) {
          var pid = pushIds[p];
          var pMsg = pushCh[pid];
          if (existingIds.has(pid)) {
            // Still alive on server -> prune from push cache
            delete pushCh[pid];
            pushCacheDirty = true;
            continue;
          }
          if (!pMsg || !pMsg.id || !pMsg.author) {
            delete pushCh[pid];
            pushCacheDirty = true;
            continue;
          }
          var pInRange = false;
          if (event.messages.length === 0) {
            pInRange = true;
          } else if (isLatestPage) {
            pInRange = compareSnowflakes(pid, oldestId) >= 0;
          } else {
            pInRange = compareSnowflakes(pid, oldestId) >= 0 && compareSnowflakes(pid, newestId) <= 0;
          }
          if (pInRange) {
            var cleanPush = Object.assign({}, pMsg);
            delete cleanPush._dcPushAt;
            saveDeletedMessageSnapshot(sch, cleanPush);
            delete pushCh[pid];
            pushCacheDirty = true;
            nativeLog("Anti-Recall promoted offline push-deleted msg id=" + pid + " ch=" + sch);
          }
        }
        if (Object.keys(pushCh).length === 0) {
          delete pushMsgCache[sch];
        }
        if (pushCacheDirty) {
          if (deletedPersistTimer) clearTimeout(deletedPersistTimer);
          deletedPersistTimer = setTimeout(function () {
            deletedPersistTimer = null;
            persistAllToNativeFile(false);
          }, 400);
        }
        // Refresh chMap / savedIds since we may have just promoted offline-deleted messages
        chMap = bucket.deletedMessages && bucket.deletedMessages[sch];
        savedIds = chMap && typeof chMap === "object" ? Object.keys(chMap) : [];
      }

      var added = 0;
      for (var j = 0; j < savedIds.length; j++) {
        var id = savedIds[j];
        if (existingIds.has(id)) {
          deletedMessageIds.add(id);
          continue;
        }
        var saved = chMap[id];
        if (!saved || !saved.id || !saved.author) continue;
        var inRange = false;
        if (event.messages.length === 0) {
          inRange = true;
        } else if (isLatestPage) {
          inRange = compareSnowflakes(id, oldestId) >= 0;
        } else {
          inRange = compareSnowflakes(id, oldestId) >= 0 && compareSnowflakes(id, newestId) <= 0;
        }
        if (!inRange) continue;

        var clean = Object.assign({}, saved);
        delete clean._dcDeletedAt;
        event.messages.push(clean);
        deletedMessageIds.add(id);
        added++;
      }

      if (added > 0) {
        event.messages.sort(function (a, b) {
          var cmp = compareSnowflakes(a && a.id, b && b.id);
          return descending ? -cmp : cmp;
        });
        nativeLog("Anti-Recall re-injected " + added + " deleted msg(s) on " + event.type + " ch=" + sch);
      }
    } catch (e) {
      warn("injectSavedDeletedMessages err: " + e);
    }
  }
  var patched = {
    fluxDispatcher: false,
    rowManager: false,
    guildMenu: false,
    sortedGuildStore: false,
    guildsBar: false,
    actionSheet: false,
    forceMutuals: false,
    mutualsComp: false,
    profileFetch: false,
    accountSwitcher: false,
  };

  function nativeLog(msg) {
    try {
      var RN = findByProps("View", "Text", "Linking");
      var Linking = RN && RN.Linking;
      if (Linking && typeof Linking.openURL === "function") {
        Linking.openURL("dcmod://log/" + encodeURIComponent(String(msg))).catch(function () {});
      }
    } catch (_) {}
  }

  // =========================================================================
  // 3B. Message Translation Engine (Google / MyMemory + Cache + Queue)
  // =========================================================================
  var translationCache = Object.create(null); // key: msgId + "::" + targetLang -> { translated, detectedLang, sourceText, targetLang, ts }
  var msgTranslateView = Object.create(null); // msgId -> "original" | "bilingual" | "translated"
  var translationInFlight = new Set();
  var translationQueue = [];
  var activeTranslateCount = 0;
  var MAX_CONCURRENT_TRANSLATE = 3;

  var TRANSLATE_LANG_NAMES = {
    "zh-TW": "繁體中文",
    "zh-CN": "簡體中文",
    en: "English",
    ja: "日本語",
    ko: "한국어",
    fr: "Français",
    de: "Deutsch",
    es: "Español",
  };

  function getLangDisplayName(code) {
    return TRANSLATE_LANG_NAMES[code] || code || "zh-TW";
  }

  function getTranslationCacheKey(msgId, targetLang) {
    return String(msgId) + "::" + String(targetLang || CFG.translateTargetLang || "zh-TW");
  }

  function getCachedTranslation(msgId, targetLang) {
    return translationCache[getTranslationCacheKey(msgId, targetLang)] || null;
  }

  function setCachedTranslation(msgId, targetLang, entry) {
    var keys = Object.keys(translationCache);
    if (keys.length > 400) {
      keys.sort(function (a, b) {
        return ((translationCache[a] && translationCache[a].ts) || 0) - ((translationCache[b] && translationCache[b].ts) || 0);
      });
      for (var i = 0; i < 80; i++) delete translationCache[keys[i]];
    }
    translationCache[getTranslationCacheKey(msgId, targetLang)] = entry;
  }

  function stripDiscordTokens(text) {
    return String(text || "")
      .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, " ")
      .replace(/<[@#][!&]?\d+>/g, " ")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function shouldSkipAutoTranslate(text, targetLang) {
    var cleaned = stripDiscordTokens(text);
    if (cleaned.length < 2) return true;
    // Skip pure numbers / punctuation
    if (!/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(cleaned)) {
      return true;
    }
    var cjk = (cleaned.match(/[\u3400-\u9FFF]/g) || []).length;
    var kana = (cleaned.match(/[\u3040-\u30FF]/g) || []).length;
    var hangul = (cleaned.match(/[\uAC00-\uD7AF]/g) || []).length;
    var latin = (cleaned.match(/[A-Za-z]/g) || []).length;
    var letters = cjk + kana + hangul + latin;
    if (letters === 0) return true;

    var tl = String(targetLang || "zh-TW").toLowerCase();
    if (tl === "zh-tw" || tl === "zh-cn") {
      if (kana === 0 && hangul === 0 && cjk / letters >= 0.5) return true;
    } else if (tl === "ja") {
      if (kana > 0 && hangul === 0) return true;
    } else if (tl === "ko") {
      if (hangul / letters >= 0.35) return true;
    } else if (tl === "en") {
      if (cjk === 0 && kana === 0 && hangul === 0 && latin / letters >= 0.85) return true;
    }
    return false;
  }

  function translateViaGoogle(text, targetLang) {
    var url =
      "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=" +
      encodeURIComponent(targetLang) +
      "&dt=t&q=" +
      encodeURIComponent(text);
    return fetch(url, { method: "GET" })
      .then(function (res) {
        if (!res.ok) throw new Error("Google HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!Array.isArray(data) || !Array.isArray(data[0])) {
          throw new Error("Invalid Google translate response");
        }
        var out = "";
        for (var i = 0; i < data[0].length; i++) {
          if (data[0][i] && typeof data[0][i][0] === "string") {
            out += data[0][i][0];
          }
        }
        var detected = typeof data[2] === "string" ? data[2] : "auto";
        if (!out.trim()) throw new Error("Empty translation");
        return { translated: out.trim(), detectedLang: detected };
      });
  }

  function translateViaMyMemory(text, targetLang) {
    var url =
      "https://api.mymemory.translated.net/get?q=" +
      encodeURIComponent(text) +
      "&langpair=" +
      encodeURIComponent("autodetect|" + targetLang);
    return fetch(url, { method: "GET" })
      .then(function (res) {
        if (!res.ok) throw new Error("MyMemory HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        var tr = data && data.responseData && data.responseData.translatedText;
        if (!tr || typeof tr !== "string" || !tr.trim()) {
          throw new Error("Empty MyMemory translation");
        }
        return { translated: tr.trim(), detectedLang: "auto" };
      });
  }

  function translateTextWithFallback(text, targetLang) {
    var tl = targetLang || CFG.translateTargetLang || "zh-TW";
    var useMyMemory = CFG.translateProvider === "mymemory";
    var primary = useMyMemory ? translateViaMyMemory : translateViaGoogle;
    var secondary = useMyMemory ? translateViaGoogle : translateViaMyMemory;
    return primary(text, tl).catch(function () {
      return secondary(text, tl);
    });
  }

  function refreshMessageRowInChat(chId, msgId) {
    try {
      var MessageStore = findByStoreName("MessageStore") || findByProps("getMessage", "getMessages");
      var FluxDispatcher =
        (MessageStore && MessageStore._dispatcher) ||
        findByProps("addInterceptor", "dispatch", "subscribe") ||
        findByProps("dispatch", "subscribe", "register");
      if (!MessageStore || !FluxDispatcher || typeof FluxDispatcher.dispatch !== "function") return;
      var msg = typeof MessageStore.getMessage === "function" ? MessageStore.getMessage(String(chId), String(msgId)) : null;
      if (!msg || !msg.id || !msg.author || !msg.author.id) return;

      var safeIso = function (val) {
        try {
          if (!val) return undefined;
          if (typeof val === "string") return val;
          if (typeof val.toISOString === "function") return val.toISOString();
          if (typeof val.valueOf === "function") {
            var ms = val.valueOf();
            if (typeof ms === "number" && isFinite(ms)) return new Date(ms).toISOString();
          }
        } catch (_) {}
        return undefined;
      };
      var author = msg.author;
      var payload = {
        id: String(msg.id),
        channel_id: String(msg.channel_id || chId),
        content: typeof msg.content === "string" ? msg.content : "",
        author: {
          id: String(author.id),
          username: author.username || "unknown",
          discriminator: author.discriminator || "0",
          avatar: author.avatar || null,
          global_name: author.globalName || author.global_name || null,
          bot: !!author.bot,
          public_flags: typeof author.publicFlags === "number" ? author.publicFlags : (author.public_flags || 0),
        },
        timestamp: safeIso(msg.timestamp) || new Date().toISOString(),
        edited_timestamp: safeIso(msg.editedTimestamp || msg.edited_timestamp) || null,
        tts: !!msg.tts,
        mention_everyone: !!msg.mentionEveryone || !!msg.mention_everyone,
        mentions: Array.isArray(msg.mentions) ? msg.mentions : [],
        mention_roles: Array.isArray(msg.mentionRoles) ? msg.mentionRoles : [],
        attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
        embeds: Array.isArray(msg.embeds) ? msg.embeds : [],
        pinned: !!msg.pinned,
        type: typeof msg.type === "number" ? msg.type : 0,
        flags: typeof msg.flags === "number" ? msg.flags : 0,
      };
      if (msg.guild_id) payload.guild_id = String(msg.guild_id);
      if (Array.isArray(msg.components) && msg.components.length > 0) payload.components = msg.components;
      if (Array.isArray(msg.stickerItems) && msg.stickerItems.length > 0) payload.sticker_items = msg.stickerItems;

      var doDispatch = function () {
        try {
          if (typeof FluxDispatcher.isDispatching === "function" && FluxDispatcher.isDispatching()) {
            setTimeout(doDispatch, 50);
            return;
          }
          FluxDispatcher.dispatch({
            type: "MESSAGE_UPDATE",
            message: payload,
            optimistic: false,
            sendMessageOptions: {},
            isPushNotification: false,
            __dcModRefresh: true,
          });
        } catch (e) {
          warn("refreshMessageRowInChat err: " + e);
        }
      };
      setTimeout(doDispatch, 15);
    } catch (e) {
      warn("refreshMessageRowInChat outer err: " + e);
    }
  }

  function pumpTranslationQueue() {
    while (activeTranslateCount < MAX_CONCURRENT_TRANSLATE && translationQueue.length > 0) {
      var job = translationQueue.shift();
      (function (j) {
        activeTranslateCount++;
        translateTextWithFallback(j.text, j.targetLang)
          .then(function (res) {
            // If auto-translated and translation is identical to original, skip noise
            var sameText = res.translated.toLowerCase() === j.text.trim().toLowerCase();
            setCachedTranslation(j.msgId, j.targetLang, {
              translated: res.translated,
              detectedLang: res.detectedLang,
              sourceText: j.text,
              targetLang: j.targetLang,
              sameText: sameText,
              ts: Date.now(),
            });
            if (j.desiredView) {
              msgTranslateView[j.msgId] = j.desiredView;
            }
            if (!sameText || j.isManual) {
              refreshMessageRowInChat(j.chId, j.msgId);
            }
            if (typeof j.onDone === "function") j.onDone(null, res);
          })
          .catch(function (err) {
            warn("Translate error for msg " + j.msgId + ": " + err);
            if (typeof j.onDone === "function") j.onDone(err);
          })
          .then(function () {
            translationInFlight.delete(j.key);
            activeTranslateCount = Math.max(0, activeTranslateCount - 1);
            pumpTranslationQueue();
          });
      })(job);
    }
  }

  function requestTranslateMessage(chId, msgId, rawText, isManual, desiredView, forceRetranslate, onDone) {
    var text = String(rawText || "").trim();
    if (!text || !chId || !msgId) return;
    var tl = CFG.translateTargetLang || "zh-TW";
    var sid = String(msgId);
    var sch = String(chId);
    var key = getTranslationCacheKey(sid, tl);

    if (!forceRetranslate) {
      var cached = translationCache[key];
      if (cached) {
        if (desiredView) msgTranslateView[sid] = desiredView;
        refreshMessageRowInChat(sch, sid);
        if (typeof onDone === "function") onDone(null, cached);
        return;
      }
    }

    if (translationInFlight.has(key)) return;
    translationInFlight.add(key);

    var job = {
      key: key,
      chId: sch,
      msgId: sid,
      text: text,
      targetLang: tl,
      isManual: !!isManual,
      desiredView: desiredView || null,
      onDone: onDone,
    };
    if (isManual) {
      translationQueue.unshift(job);
    } else {
      translationQueue.push(job);
    }
    pumpTranslationQueue();
  }

  function setMessageTranslateView(chId, msgId, viewMode) {
    msgTranslateView[String(msgId)] = viewMode;
    refreshMessageRowInChat(String(chId), String(msgId));
  }

  function getEffectiveTranslateView(msgId) {
    var sid = String(msgId);
    if (msgTranslateView[sid]) return msgTranslateView[sid];
    if (CFG.translateMode === "auto_replace") return "translated";
    if (CFG.translateMode === "auto_bilingual") return "bilingual";
    return "original";
  }

  function setupAntiRecall() {
    if (!CFG.antiRecall && !CFG.translateEnabled) return;

    var MessageStore = findByStoreName("MessageStore") || findByProps("getMessage", "getMessages");
    var FluxDispatcher =
      (MessageStore && MessageStore._dispatcher) ||
      findByProps("addInterceptor", "dispatch", "subscribe") ||
      findByProps("_interceptors", "dispatch", "subscribe") ||
      findByProps("dispatch", "subscribe", "register");
    var SelectedChannelStore =
      findByStoreName("SelectedChannelStore") || findByProps("getChannelId", "getVoiceChannelId");

    function safeIsoTime(val, fallbackNow) {
      try {
        if (!val) return fallbackNow ? new Date().toISOString() : undefined;
        if (typeof val === "string") return val;
        if (typeof val.toISOString === "function") return val.toISOString();
        if (typeof val.valueOf === "function") {
          var ms = val.valueOf();
          if (typeof ms === "number" && isFinite(ms)) return new Date(ms).toISOString();
        }
        var d = new Date(val);
        if (!isNaN(d.getTime())) return d.toISOString();
      } catch (_) {}
      return fallbackNow ? new Date().toISOString() : undefined;
    }

    function buildSafeMessageUpdatePayload(msg, chId, guildId) {
      if (!msg || !msg.id || !msg.author || !msg.author.id) return null;
      var author = msg.author;
      var payload = {
        id: String(msg.id),
        channel_id: String(msg.channel_id || chId),
        content: typeof msg.content === "string" ? msg.content : "",
        author: {
          id: String(author.id),
          username: author.username || "unknown",
          discriminator: author.discriminator || "0",
          avatar: author.avatar || null,
          global_name: author.globalName || author.global_name || null,
          bot: !!author.bot,
          public_flags: typeof author.publicFlags === "number" ? author.publicFlags : (author.public_flags || 0),
        },
        timestamp: safeIsoTime(msg.timestamp, true),
        edited_timestamp: safeIsoTime(msg.editedTimestamp || msg.edited_timestamp, true),
        tts: !!msg.tts,
        mention_everyone: !!msg.mentionEveryone || !!msg.mention_everyone,
        mentions: Array.isArray(msg.mentions) ? msg.mentions : [],
        mention_roles: Array.isArray(msg.mentionRoles) ? msg.mentionRoles : (Array.isArray(msg.mention_roles) ? msg.mention_roles : []),
        attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
        embeds: Array.isArray(msg.embeds) ? msg.embeds : [],
        pinned: !!msg.pinned,
        type: typeof msg.type === "number" ? msg.type : 0,
        flags: typeof msg.flags === "number" ? msg.flags : 0,
      };
      var gid = guildId || msg.guild_id;
      if (gid) payload.guild_id = String(gid);
      if (Array.isArray(msg.components) && msg.components.length > 0) payload.components = msg.components;
      if (Array.isArray(msg.stickerItems) && msg.stickerItems.length > 0) payload.sticker_items = msg.stickerItems;
      return payload;
    }

    function scheduleVisualRefresh(dispatcher, sch, sid, guildId, delayMs) {
      setTimeout(function () {
        try {
          // Only dispatch visual refresh if the user is currently viewing this channel;
          // otherwise deletedMessageIds already marks it when they open the channel later.
          var curCh =
            SelectedChannelStore && typeof SelectedChannelStore.getChannelId === "function"
              ? SelectedChannelStore.getChannelId()
              : null;
          if (!curCh || String(curCh) !== sch) return;

          if (!MessageStore) {
            MessageStore = findByStoreName("MessageStore") || findByProps("getMessage", "getMessages");
          }
          var msg =
            MessageStore && typeof MessageStore.getMessage === "function"
              ? MessageStore.getMessage(sch, sid)
              : null;
          var payload = buildSafeMessageUpdatePayload(msg, sch, guildId);
          if (!payload || !dispatcher || typeof dispatcher.dispatch !== "function") return;
          if (typeof dispatcher.isDispatching === "function" && dispatcher.isDispatching()) {
            scheduleVisualRefresh(dispatcher, sch, sid, guildId, 80);
            return;
          }
          dispatcher.dispatch({
            type: "MESSAGE_UPDATE",
            message: payload,
            optimistic: false,
            sendMessageOptions: {},
            isPushNotification: false,
            __dcModRefresh: true,
          });
        } catch (e) {
          warn("Anti-Recall refresh dispatch err: " + e);
        }
      }, delayMs || 30);
    }

    function handleDeleteEvent(event, dispatcher) {
      if (!event || event.__dcModAllowDelete) return false;
      if (event.__dcModHandled) return true;

      if (event.type === "CHANNEL_SELECT" && !patched.rowManager) {
        setTimeout(setupAntiRecall, 100);
        return false;
      }

      // Re-inject persisted deleted messages whenever Discord reloads a channel from server or SQLite
      if (
        (event.type === "LOAD_MESSAGES_SUCCESS" || event.type === "LOCAL_MESSAGES_LOADED") &&
        !event.__dcModReinjected
      ) {
        event.__dcModReinjected = true;
        injectSavedDeletedMessages(event);
        return false;
      }

      if (event.type === "MESSAGE_DELETE") {
        if (!patched.rowManager) {
          // NEVER run module scan synchronously inside FluxDispatcher!
          setTimeout(setupAntiRecall, 50);
        }
        var id = event.id || event.messageId;
        var chId = event.channelId || event.channel_id;
        if (!id || !chId) return false;

        event.__dcModHandled = true;
        var sid = String(id);
        var sch = String(chId);
        deletedMessageIds.add(sid);

        // Snapshot message synchronously from MessageStore before anything else can touch it
        try {
          if (!MessageStore) {
            MessageStore = findByStoreName("MessageStore") || findByProps("getMessage", "getMessages");
          }
          var origMsg =
            MessageStore && typeof MessageStore.getMessage === "function"
              ? MessageStore.getMessage(sch, sid)
              : null;
          var snap = buildSafeMessageUpdatePayload(origMsg, sch, event.guildId || event.guild_id);
          if (snap) {
            saveDeletedMessageSnapshot(sch, snap);
          }
        } catch (_) {}

        log("Anti-Recall intercepted MESSAGE_DELETE id=" + sid + " ch=" + sch);
        nativeLog("Anti-Recall intercepted MESSAGE_DELETE id=" + sid + " ch=" + sch);

        scheduleVisualRefresh(dispatcher, sch, sid, event.guildId || event.guild_id, 30);
        return true; // DROP original MESSAGE_DELETE!
      }

      if (event.type === "MESSAGE_DELETE_BULK" && Array.isArray(event.ids)) {
        var bulkCh = event.channelId || event.channel_id;
        if (!bulkCh) return false;
        event.__dcModHandled = true;
        var bch = String(bulkCh);
        if (!MessageStore) {
          MessageStore = findByStoreName("MessageStore") || findByProps("getMessage", "getMessages");
        }
        for (var i = 0; i < event.ids.length; i++) {
          var bsid = String(event.ids[i]);
          deletedMessageIds.add(bsid);
          try {
            var bm =
              MessageStore && typeof MessageStore.getMessage === "function"
                ? MessageStore.getMessage(bch, bsid)
                : null;
            var bsnap = buildSafeMessageUpdatePayload(bm, bch, event.guildId || event.guild_id);
            if (bsnap) saveDeletedMessageSnapshot(bch, bsnap);
          } catch (_) {}
        }
        log("Anti-Recall intercepted MESSAGE_DELETE_BULK count=" + event.ids.length + " ch=" + bch);
        nativeLog("Anti-Recall intercepted MESSAGE_DELETE_BULK count=" + event.ids.length + " ch=" + bch);
        var limit = Math.min(event.ids.length, 15);
        for (var j = 0; j < limit; j++) {
          scheduleVisualRefresh(dispatcher, bch, String(event.ids[j]), event.guildId || event.guild_id, 40 + j * 25);
        }
        return true; // DROP original MESSAGE_DELETE_BULK!
      }

      return false;
    }

    if (CFG.antiRecall && FluxDispatcher && !patched.fluxDispatcher) {
      patched.fluxDispatcher = true;

      // 1. Official FluxDispatcher.addInterceptor (catches internal _dispatch & bound dispatch!)
      if (typeof FluxDispatcher.addInterceptor === "function") {
        FluxDispatcher.addInterceptor(function (event) {
          try {
            return handleDeleteEvent(event, FluxDispatcher);
          } catch (e) {
            warn("Anti-Recall interceptor error: " + e);
            return false;
          }
        });
      } else if (Array.isArray(FluxDispatcher._interceptors)) {
        FluxDispatcher._interceptors.unshift(function (event) {
          try {
            return handleDeleteEvent(event, FluxDispatcher);
          } catch (_) {
            return false;
          }
        });
      }

      // 2. Also wrap _dispatch, _dispatchWithLogging, _dispatchWithDevtools, dirtyDispatch & dispatch
      var dispatchMethods = [
        "_dispatch",
        "_dispatchWithLogging",
        "_dispatchWithDevtools",
        "dirtyDispatch",
        "dispatch",
      ];
      var wrappedList = [];
      for (var dm = 0; dm < dispatchMethods.length; dm++) {
        (function (mName) {
          if (typeof FluxDispatcher[mName] === "function") {
            var origFn = FluxDispatcher[mName];
            FluxDispatcher[mName] = function (event) {
              try {
                if (handleDeleteEvent(event, FluxDispatcher)) return;
              } catch (_) {}
              return origFn.apply(this, arguments);
            };
            wrappedList.push(mName);
          }
        })(dispatchMethods[dm]);
      }

      var patchInfo =
        "Patched FluxDispatcher (fromMsgStore=" +
        !!(MessageStore && MessageStore._dispatcher === FluxDispatcher) +
        ", addInterceptor=" +
        (typeof FluxDispatcher.addInterceptor === "function") +
        ", wrapped=[" +
        wrappedList.join(",") +
        "], hasMsgStore=" +
        !!MessageStore +
        ")";
      log(patchInfo);
      nativeLog(patchInfo);
    }

    // Patch RowManager.prototype.generate to mark deleted messages with (delete) + light red background block
    if (!patched.rowManager) {
      var rmMod = findModuleWithExport(function (exp) {
        if (exp.default && exp.default.prototype && typeof exp.default.prototype.generate === "function") {
          if (exp.default.name === "RowManager" || typeof exp.default.prototype.handleTap === "function") {
            return "default";
          }
        }
        if (exp.prototype && typeof exp.prototype.generate === "function" && typeof exp.prototype.handleTap === "function") {
          return "__self__";
        }
        if (typeof exp === "object") {
          var ks = Object.keys(exp);
          if (ks.length <= 12) {
            for (var i = 0; i < ks.length; i++) {
              var v = exp[ks[i]];
              if (
                typeof v === "function" &&
                v.prototype &&
                typeof v.prototype.generate === "function" &&
                (v.name === "RowManager" || typeof v.prototype.handleTap === "function")
              ) {
                return ks[i];
              }
            }
          }
        }
        return null;
      });

      if (rmMod) {
        var RowManager = rmMod.key === "__self__" ? rmMod.exports : rmMod.exports[rmMod.key];
        var origGenerate = RowManager.prototype.generate;
        var RN = findByProps("processColor", "View");
        var processColor = RN && RN.processColor;
        var cachedBgColor =
          typeof processColor === "function" ? processColor("rgba(229, 57, 53, 0.16)") : 0x29e53935;
        var cachedGutterColor =
          typeof processColor === "function" ? processColor("rgba(229, 57, 53, 0.85)") : (0xd9e53935 | 0);

        RowManager.prototype.generate = function (data) {
          var row = origGenerate.apply(this, arguments);
          try {
            var msgId =
              (data && data.message && data.message.id) ||
              (row && row.message && row.message.id);
            // Strictly guard row.type === 1 (MessageRow) so we never corrupt separator/loading/group rows
            if (row && row.type === 1 && row.message && msgId) {
              var sid = String(msgId);
              var isDeleted = CFG.antiRecall && deletedMessageIds.has(sid);

              // 1. Translation rendering (original / bilingual / translated)
              if (CFG.translateEnabled) {
                var rawText =
                  data && data.message && typeof data.message.content === "string"
                    ? data.message.content
                    : "";
                var chIdForTr =
                  (data && data.message && (data.message.channel_id || data.message.channelId)) ||
                  (row.message && (row.message.channel_id || row.message.channelId)) ||
                  (data && data.channelId);
                var trEntry = getCachedTranslation(sid, CFG.translateTargetLang);
                var viewMode = getEffectiveTranslateView(sid);

                // Auto-translate in background when auto_bilingual or auto_replace is active
                if (
                  !trEntry &&
                  rawText &&
                  chIdForTr &&
                  (CFG.translateMode === "auto_bilingual" || CFG.translateMode === "auto_replace") &&
                  msgTranslateView[sid] !== "original" &&
                  !shouldSkipAutoTranslate(rawText, CFG.translateTargetLang)
                ) {
                  requestTranslateMessage(chIdForTr, sid, rawText, false, null, false);
                }

                if (trEntry && trEntry.translated && viewMode !== "original") {
                  if (viewMode === "translated") {
                    row.message.content = [{ content: trEntry.translated, type: "text" }];
                    var trEdited = row.message.edited;
                    if (!trEdited || String(trEdited).indexOf("譯文") === -1) {
                      row.message.edited = trEdited ? trEdited + " · 🌐 譯文" : "🌐 譯文";
                    }
                  } else if (viewMode === "bilingual" && Array.isArray(row.message.content)) {
                    var hasBilingual = false;
                    for (var bi = 0; bi < row.message.content.length; bi++) {
                      var bNode = row.message.content[bi];
                      if (bNode && typeof bNode.content === "string" && bNode.content.indexOf("🌐 ") !== -1) {
                        hasBilingual = true;
                        break;
                      }
                    }
                    if (!hasBilingual) {
                      row.message.content = row.message.content.concat([
                        {
                          content:
                            (row.message.content.length > 0 ? "\n────────\n" : "") +
                            "🌐 " +
                            trEntry.translated,
                          type: "text",
                        },
                      ]);
                    }
                  }
                }
              }

              // 2. Anti-Recall deleted message marking
              if (isDeleted) {
                var oldEdited = row.message.edited;
                if (!oldEdited || String(oldEdited).indexOf("delete") === -1) {
                  row.message.edited = oldEdited ? oldEdited + " (delete)" : "(delete)";
                }
                if (Array.isArray(row.message.content)) {
                  var alreadyTagged = false;
                  for (var ci = 0; ci < row.message.content.length; ci++) {
                    var node = row.message.content[ci];
                    if (node && typeof node.content === "string" && node.content.indexOf("(delete)") !== -1) {
                      alreadyTagged = true;
                      break;
                    }
                  }
                  if (!alreadyTagged) {
                    row.message.content = row.message.content.concat([
                      { content: row.message.content.length > 0 ? " (delete)" : "(delete)", type: "text" },
                    ]);
                  }
                }
                if (
                  typeof cachedBgColor === "number" &&
                  isFinite(cachedBgColor) &&
                  typeof cachedGutterColor === "number" &&
                  isFinite(cachedGutterColor)
                ) {
                  row.backgroundHighlight = {
                    backgroundColor: cachedBgColor,
                    gutterColor: cachedGutterColor,
                  };
                }
              }
            }
          } catch (e) {
            warn("RowManager.generate patch error: " + e);
          }
          return row;
        };
        patched.rowManager = true;
        log("Patched RowManager.prototype.generate");
        nativeLog("Patched RowManager.prototype.generate (id=" + rmMod.id + ")");
      }
    }
  }

  // =========================================================================
  // 4. Feature 2 & 3: Pin Servers + Divider + One-Click Collapse Unpinned
  // =========================================================================

  // 4A. Long-press Guild Menu Hook (getGuildsBarGuildMenuItems + ActionSheet fallback)
  function setupGuildLongPressMenu() {
    if (!CFG.pinCollapse) return;

    if (!patched.guildMenu) {
      var menuMod = findByDisplayNameOrFnName("getGuildsBarGuildMenuItems");
      if (!menuMod) {
        menuMod = findModuleWithExport(function (exp) {
          if (typeof exp !== "object") return null;
          var keys = Object.keys(exp);
          for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (
              k.toLowerCase().indexOf("guildsbar") !== -1 &&
              k.toLowerCase().indexOf("menu") !== -1 &&
              typeof exp[k] === "function"
            ) {
              return k;
            }
          }
          return null;
        });
      }

      if (menuMod) {
        var origFn = menuMod.exports[menuMod.key];
        var pinIconMod = findByDisplayNameOrFnName("PinIcon");
        var PinIconComp = pinIconMod ? pinIconMod.exports[pinIconMod.key] : null;
        var folderIconMod = findByDisplayNameOrFnName("FolderIcon");
        var FolderIconComp = folderIconMod ? folderIconMod.exports[folderIconMod.key] : null;

        menuMod.exports[menuMod.key] = function () {
          var items = origFn.apply(this, arguments);
          try {
            var guildId = null;
            for (var i = 0; i < arguments.length; i++) {
              var arg = arguments[i];
              if (!arg) continue;
              if (typeof arg === "string" && /^\d{15,22}$/.test(arg)) {
                guildId = arg;
                break;
              }
              if (typeof arg === "object") {
                if (arg.guild && arg.guild.id) {
                  guildId = String(arg.guild.id);
                  break;
                }
                if (arg.guildId) {
                  guildId = String(arg.guildId);
                  break;
                }
                if (arg.id && /^\d{15,22}$/.test(String(arg.id))) {
                  guildId = String(arg.id);
                  break;
                }
              }
            }

            if (guildId && Array.isArray(items)) {
              var pinned = isGuildPinned(guildId);
              var fallbackIcon = items.length > 0 && items[0] ? items[0].IconComponent : undefined;
              var pinItem = {
                IconComponent: PinIconComp || fallbackIcon,
                label: pinned ? "取消置頂服務器" : "置頂服務器",
                action: function () {
                  togglePinGuild(guildId);
                },
              };
              var collapseItem = {
                IconComponent: FolderIconComp || fallbackIcon,
                label: state.unpinnedCollapsed ? "展開未置頂服務器" : "收合未置頂服務器",
                action: function () {
                  toggleCollapseUnpinned();
                },
              };
              var next = items.slice();
              next.unshift(pinItem, collapseItem);
              return next;
            }
          } catch (e) {
            warn("getGuildsBarGuildMenuItems patch error: " + e);
          }
          return items;
        };
        patched.guildMenu = true;
        log("Patched " + menuMod.key + " (module " + menuMod.id + ") for Guild Long-Press Pin");
      }
    }

    // ActionSheet hook moved to setupMessageActionSheetHook() so it works independently of pinCollapse
  }

  function createTranslateSheetBar(React, RN, message, channel, hideSheet) {
    var View = RN.View;
    var Text = RN.Text;
    var Pressable = RN.Pressable || RN.TouchableOpacity;

    return function DcModTranslateSheetBar() {
      var msgId = message && message.id ? String(message.id) : "";
      var chId =
        (message && (message.channel_id || message.channelId)) ||
        (channel && channel.id) ||
        "";
      var rawText = message && typeof message.content === "string" ? message.content.trim() : "";

      var tickState = React.useState(0);
      var setTick = tickState[1];
      var busyState = React.useState(false);
      var busy = busyState[0];
      var setBusy = busyState[1];

      if (!CFG.translateEnabled || !msgId || !chId || !rawText) return null;

      var targetLang = CFG.translateTargetLang || "zh-TW";
      var cached = getCachedTranslation(msgId, targetLang);
      var currentView = cached ? getEffectiveTranslateView(msgId) : "original";

      function doTranslate(desiredView, force) {
        if (busy) return;
        setBusy(true);
        requestTranslateMessage(String(chId), msgId, rawText, true, desiredView, !!force, function () {
          setBusy(false);
          setTick(function (v) {
            return v + 1;
          });
          if (typeof hideSheet === "function") {
            try {
              hideSheet();
            } catch (_) {}
          }
        });
      }

      function switchView(mode) {
        if (!cached && mode !== "original") {
          doTranslate(mode, false);
          return;
        }
        setMessageTranslateView(String(chId), msgId, mode);
        if (typeof hideSheet === "function") {
          try {
            hideSheet();
          } catch (_) {}
        }
      }

      function makeSegBtn(label, active, onPress) {
        return React.createElement(
          Pressable,
          {
            onPress: onPress,
            style: {
              flex: 1,
              paddingVertical: 8,
              borderRadius: 10,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: active ? "#5865F2" : "transparent",
            },
          },
          React.createElement(
            Text,
            {
              style: {
                color: active ? "#FFFFFF" : "#B5BAC1",
                fontSize: 13,
                fontWeight: active ? "700" : "500",
              },
            },
            label
          )
        );
      }

      var headerText =
        "🌐 訊息翻譯 → " +
        getLangDisplayName(targetLang) +
        (cached && cached.detectedLang && cached.detectedLang !== "auto"
          ? " (" + cached.detectedLang + ")"
          : "");

      return React.createElement(
        View,
        {
          style: {
            marginHorizontal: 16,
            marginTop: 8,
            marginBottom: 8,
            padding: 12,
            borderRadius: 14,
            backgroundColor: "#1E1F22",
            borderWidth: 1,
            borderColor: "#35373C",
          },
        },
        React.createElement(
          View,
          {
            style: {
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 10,
            },
          },
          React.createElement(
            Text,
            {
              style: {
                color: "#DBDEE1",
                fontSize: 12.5,
                fontWeight: "600",
              },
            },
            busy ? "🌐 正在翻譯中..." : headerText
          ),
          cached
            ? React.createElement(
                Pressable,
                {
                  onPress: function () {
                    doTranslate(currentView === "original" ? "bilingual" : currentView, true);
                  },
                  style: {
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                    backgroundColor: "#2B2D31",
                  },
                },
                React.createElement(
                  Text,
                  { style: { color: "#949BA4", fontSize: 11.5, fontWeight: "600" } },
                  "↻ 重譯"
                )
              )
            : null
        ),
        cached
          ? React.createElement(
              View,
              {
                style: {
                  flexDirection: "row",
                  backgroundColor: "#2B2D31",
                  borderRadius: 12,
                  padding: 3,
                },
              },
              makeSegBtn("原文", currentView === "original", function () {
                switchView("original");
              }),
              makeSegBtn("雙語對照", currentView === "bilingual", function () {
                switchView("bilingual");
              }),
              makeSegBtn("僅譯文", currentView === "translated", function () {
                switchView("translated");
              })
            )
          : React.createElement(
              View,
              { style: { flexDirection: "row" } },
              React.createElement(
                Pressable,
                {
                  onPress: function () {
                    doTranslate("bilingual", false);
                  },
                  style: {
                    flex: 1,
                    paddingVertical: 9,
                    borderRadius: 10,
                    backgroundColor: "#5865F2",
                    alignItems: "center",
                    marginRight: 8,
                  },
                },
                React.createElement(
                  Text,
                  { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" } },
                  busy ? "翻譯中..." : "雙語對照翻譯"
                )
              ),
              React.createElement(
                Pressable,
                {
                  onPress: function () {
                    doTranslate("translated", false);
                  },
                  style: {
                    flex: 1,
                    paddingVertical: 9,
                    borderRadius: 10,
                    backgroundColor: "#2B2D31",
                    alignItems: "center",
                  },
                },
                React.createElement(
                  Text,
                  { style: { color: "#DBDEE1", fontSize: 13, fontWeight: "600" } },
                  "替換原文翻譯"
                )
              )
            )
      );
    };
  }

  function injectTranslateBarIntoTree(React, tree, barElement, depth) {
    if (!tree || typeof tree !== "object" || depth > 8) return tree;
    try {
      var props = tree.props;
      if (props && props.children) {
        var typeName =
          (typeof tree.type === "function" && (tree.type.displayName || tree.type.name)) ||
          (typeof tree.type === "object" && tree.type && (tree.type.displayName || (tree.type.render && tree.type.render.name))) ||
          "";
        // Target the ActionSheet scroll/content container so our bar scrolls cleanly with the sheet
        if (
          typeName.indexOf("ScrollView") !== -1 ||
          typeName.indexOf("ActionSheet") !== -1 ||
          (Array.isArray(props.children) && props.children.length >= 2 && depth >= 1)
        ) {
          var newChildren = Array.isArray(props.children)
            ? [barElement].concat(props.children)
            : [barElement, props.children];
          return React.cloneElement(tree, null, newChildren);
        }
        if (Array.isArray(props.children)) {
          for (var i = 0; i < props.children.length; i++) {
            var ch = props.children[i];
            if (ch && typeof ch === "object" && ch.props) {
              var patchedChild = injectTranslateBarIntoTree(React, ch, barElement, depth + 1);
              if (patchedChild !== ch) {
                var arr = props.children.slice();
                arr[i] = patchedChild;
                return React.cloneElement(tree, null, arr);
              }
            }
          }
        } else if (typeof props.children === "object") {
          var singlePatched = injectTranslateBarIntoTree(React, props.children, barElement, depth + 1);
          if (singlePatched !== props.children) {
            return React.cloneElement(tree, null, singlePatched);
          }
        }
      }
    } catch (_) {}
    return tree;
  }

  function setupMessageActionSheetHook() {
    if (patched.actionSheet) return;
    var ActionSheet = findByProps("openLazy", "hideActionSheet") || findByProps("open", "hideActionSheet");
    var React = findByProps("createElement", "useState", "useEffect");
    var RN = findByProps("View", "Text", "StyleSheet");
    if (!ActionSheet || !React || !RN) return;

    function wrapSheetComponent(OrigComp, sheetProps) {
      var msg = sheetProps && sheetProps.message;
      var ch = sheetProps && sheetProps.channel;
      if (!msg || !msg.id || typeof msg.content !== "string" || !msg.content.trim()) {
        return OrigComp;
      }
      var BarComp = createTranslateSheetBar(React, RN, msg, ch, function () {
        if (typeof ActionSheet.hideActionSheet === "function") {
          ActionSheet.hideActionSheet();
        }
      });
      return function DcModMessageSheetWrapper(innerProps) {
        var rendered =
          typeof OrigComp === "function"
            ? OrigComp(innerProps)
            : React.createElement(OrigComp, innerProps);
        try {
          var barEl = React.createElement(BarComp, { key: "__dc_mod_translate_bar__" });
          var injected = injectTranslateBarIntoTree(React, rendered, barEl, 0);
          if (injected !== rendered) return injected;
          return React.createElement(React.Fragment, null, barEl, rendered);
        } catch (e) {
          warn("DcModMessageSheetWrapper err: " + e);
          return rendered;
        }
      };
    }

    if (typeof ActionSheet.openLazy === "function") {
      var origOpenLazy = ActionSheet.openLazy;
      ActionSheet.openLazy = function (componentPromise, key, props) {
        try {
          log("ActionSheet.openLazy key=" + key + " propsKeys=" + (props ? Object.keys(props).join(",") : "null"));
          var isMsgSheet =
            CFG.translateEnabled &&
            (key === "MessageLongPressActionSheet" ||
              (props && props.message && props.message.id && typeof props.message.content === "string"));
          if (isMsgSheet && componentPromise && typeof componentPromise.then === "function") {
            var wrappedPromise = componentPromise.then(function (mod) {
              try {
                if (mod && typeof mod.default === "function") {
                  return Object.assign({}, mod, { default: wrapSheetComponent(mod.default, props) });
                }
                if (typeof mod === "function") {
                  return wrapSheetComponent(mod, props);
                }
              } catch (e) {
                warn("openLazy wrap err: " + e);
              }
              return mod;
            });
            return origOpenLazy.call(this, wrappedPromise, key, props);
          }
        } catch (e) {
          warn("ActionSheet.openLazy hook err: " + e);
        }
        return origOpenLazy.apply(this, arguments);
      };
    }

    if (typeof ActionSheet.open === "function") {
      var origOpen = ActionSheet.open;
      ActionSheet.open = function (key, component, props) {
        try {
          log("ActionSheet.open key=" + key + " propsKeys=" + (props ? Object.keys(props).join(",") : "null"));
          var isMsgSheet =
            CFG.translateEnabled &&
            (key === "MessageLongPressActionSheet" ||
              (props && props.message && props.message.id && typeof props.message.content === "string"));
          if (isMsgSheet && typeof component === "function") {
            return origOpen.call(this, key, wrapSheetComponent(component, props), props);
          }
        } catch (_) {}
        return origOpen.apply(this, arguments);
      };
    }

    patched.actionSheet = true;
    log("Patched ActionSheet for Message Translation");
    nativeLog("Patched ActionSheet for Message Translation");
  }

  // 4B. Compact Collapse Button (placed in existing section-separator to avoid Y-offset drift!)
  function createCollapseButtonComponent(React, RN) {
    var View = RN.View;
    var Text = RN.Text;
    var Pressable = RN.Pressable || RN.TouchableOpacity;

    return function DcModCollapseBar(props) {
      var collapsed = !!props.collapsed;
      var unpinnedCount = props.unpinnedCount || 0;

      return React.createElement(
        View,
        {
          style: {
            width: "100%",
            height: 30,
            alignItems: "center",
            justifyContent: "center",
          },
        },
        React.createElement(
          Pressable,
          {
            onPress: toggleCollapseUnpinned,
            hitSlop: { top: 6, bottom: 6, left: 10, right: 10 },
            accessibilityRole: "button",
            accessibilityLabel: collapsed ? "展開未置頂服務器" : "收合未置頂服務器",
            style: function (pressState) {
              var pressed = pressState && pressState.pressed;
              return {
                minWidth: 48,
                height: 24,
                paddingHorizontal: 6,
                borderRadius: 12,
                backgroundColor: collapsed ? "#5865F2" : "#313338",
                borderWidth: 1,
                borderColor: collapsed ? "#7983F5" : "#4E5058",
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "row",
                opacity: pressed ? 0.7 : 1,
              };
            },
          },
          React.createElement(
            Text,
            {
              style: {
                color: "#FFFFFF",
                fontSize: 10,
                fontWeight: "700",
                includeFontPadding: false,
              },
            },
            collapsed ? "▼ " + unpinnedCount : "▲ 收合"
          )
        )
      );
    };
  }

  // Track pinned/unpinned counts from SortedGuildStore
  var treeStats = {
    pinnedCount: 0,
    unpinnedCount: 0,
    cachedOrigTree: null,
    cachedVersion: -1,
    cachedResultTree: null,
  };

  function setupSortedGuildStoreHook() {
    if (!CFG.pinCollapse || patched.sortedGuildStore) return;
    var SortedGuildStore =
      findByStoreName("SortedGuildStore") || findByProps("getGuildsTree", "getFlattenedGuildIds");
    if (!SortedGuildStore || typeof SortedGuildStore.getGuildsTree !== "function") return;

    var origGetTree = SortedGuildStore.getGuildsTree;
    SortedGuildStore.getGuildsTree = function () {
      var origTree = origGetTree.apply(this, arguments);
      try {
        if (!origTree || !origTree.root || !Array.isArray(origTree.root.children)) {
          return origTree;
        }
        if (
          treeStats.cachedOrigTree === origTree &&
          treeStats.cachedVersion === state.version &&
          treeStats.cachedResultTree
        ) {
          return treeStats.cachedResultTree;
        }

        var children = origTree.root.children;
        var pinnedById = Object.create(null);
        var unpinnedNodes = [];

        for (var i = 0; i < children.length; i++) {
          var node = children[i];
          if (node && node.type === "guild" && node.id && isGuildPinned(node.id)) {
            pinnedById[String(node.id)] = node;
          } else {
            unpinnedNodes.push(node);
          }
        }

        var pinnedNodes = [];
        for (var p = 0; p < state.pinnedGuildIds.length; p++) {
          var pid = state.pinnedGuildIds[p];
          if (pinnedById[pid]) {
            pinnedNodes.push(pinnedById[pid]);
          }
        }

        treeStats.pinnedCount = pinnedNodes.length;
        treeStats.unpinnedCount = unpinnedNodes.length;

        var finalChildren = state.unpinnedCollapsed
          ? pinnedNodes
          : pinnedNodes.concat(unpinnedNodes);

        var clonedTree = Object.create(Object.getPrototypeOf(origTree));
        Object.assign(clonedTree, origTree);
        clonedTree.root = Object.assign({}, origTree.root, { children: finalChildren });
        if (typeof origTree.version === "number") {
          clonedTree.version = origTree.version + state.version * 100000;
        }

        treeStats.cachedOrigTree = origTree;
        treeStats.cachedVersion = state.version;
        treeStats.cachedResultTree = clonedTree;
        return clonedTree;
      } catch (e) {
        warn("SortedGuildStore.getGuildsTree patch error: " + e);
        return origTree;
      }
    };

    patched.sortedGuildStore = true;
    log("Patched SortedGuildStore.getGuildsTree");
  }

  // Idempotent virtual section builder: reads exact guildId from each section's element,
  // inserts ZERO extra sections (uses existing sepIdx for collapse button & 0dp bottom border for divider).
  function buildZeroDriftSections(ldp) {
    var origSections = ldp.sections;
    if (!Array.isArray(origSections) || origSections.length === 0) return null;

    var sepIdx = 7;
    if (typeof ldp.getAnchorIdFromIndex === "function") {
      var maxScan = Math.min(origSections.length, 20);
      for (var i = 0; i < maxScan; i++) {
        try {
          if (ldp.getAnchorIdFromIndex(i, 0) === "section-separator") {
            sepIdx = i;
            break;
          }
        } catch (_) {}
      }
    }

    var guildStart = sepIdx + 1;
    var pinnedById = Object.create(null);
    var unpinnedOrigSecs = [];
    var footerOrigSecs = [];

    for (var s = guildStart; s < origSections.length; s++) {
      var rows = origSections[s];
      if (rows <= 0) {
        footerOrigSecs.push(s);
        continue;
      }
      var gid = null;
      try {
        var el = typeof ldp.renderItem === "function" ? ldp.renderItem(s, 0) : null;
        if (el && el.props) {
          if (el.props.guildId) gid = String(el.props.guildId);
          else if (el.props.guild && el.props.guild.id) gid = String(el.props.guild.id);
        }
      } catch (_) {}

      if (gid && isGuildPinned(gid)) {
        pinnedById[gid] = s;
      } else {
        unpinnedOrigSecs.push(s);
      }
    }

    var pinnedOrigSecs = [];
    for (var p = 0; p < state.pinnedGuildIds.length; p++) {
      var pid = state.pinnedGuildIds[p];
      if (pinnedById[pid] !== undefined) {
        pinnedOrigSecs.push(pinnedById[pid]);
      }
    }

    // Build virtual mapping with ZERO extra sections!
    var vMap = [];
    var origToVirtual = Object.create(null);

    for (var h = 0; h <= sepIdx; h++) {
      origToVirtual[h] = vMap.length;
      vMap.push(h);
    }

    for (var pi = 0; pi < pinnedOrigSecs.length; pi++) {
      var ps = pinnedOrigSecs[pi];
      origToVirtual[ps] = vMap.length;
      vMap.push(ps);
    }

    if (!state.unpinnedCollapsed) {
      for (var ui = 0; ui < unpinnedOrigSecs.length; ui++) {
        var us = unpinnedOrigSecs[ui];
        origToVirtual[us] = vMap.length;
        vMap.push(us);
      }
    }

    for (var fi = 0; fi < footerOrigSecs.length; fi++) {
      var fs = footerOrigSecs[fi];
      origToVirtual[fs] = vMap.length;
      vMap.push(fs);
    }

    var newSections = new Array(vMap.length);
    for (var vi = 0; vi < vMap.length; vi++) {
      newSections[vi] = origSections[vMap[vi]];
    }

    var displayUnpinnedCount =
      unpinnedOrigSecs.length > 0 ? unpinnedOrigSecs.length : treeStats.unpinnedCount;

    return {
      sepIdx: sepIdx,
      vMap: vMap,
      origToVirtual: origToVirtual,
      newSections: newSections,
      pinnedCount: pinnedOrigSecs.length,
      unpinnedCount: displayUnpinnedCount,
      lastPinnedSec: pinnedOrigSecs.length > 0 ? sepIdx + pinnedOrigSecs.length : -1,
    };
  }

  // 4C. Hook useGuildsBarProps (zero index-shift! Uses existing section-separator + pinned divider line)
  function setupGuildsBarHook() {
    if (!CFG.pinCollapse || patched.guildsBar) return;

    var React = findByProps("createElement", "useState", "useEffect");
    var RN = findByProps("View", "Text", "StyleSheet");
    if (!React || !RN) return;

    setupSortedGuildStoreHook();

    var View = RN.View;
    var DcModCollapseBar = createCollapseButtonComponent(React, RN);

    var propsMod = findByDisplayNameOrFnName("useGuildsBarProps");
    if (propsMod) {
      var origUseProps = propsMod.exports[propsMod.key];
      propsMod.exports[propsMod.key] = function () {
        var tickState = React.useState(0);
        var setTick = tickState[1];
        React.useEffect(function () {
          var onChange = function () {
            setTick(function (v) {
              return v + 1;
            });
          };
          state.listeners.add(onChange);
          return function () {
            state.listeners.delete(onChange);
          };
        }, []);

        var res = origUseProps.apply(this, arguments);
        try {
          if (res && res.listDataProps && Array.isArray(res.listDataProps.sections)) {
            var ldp = res.listDataProps;
            var virt = buildZeroDriftSections(ldp);
            if (virt) {
              var vMap = virt.vMap;
              var origToVirtual = virt.origToVirtual;
              var sepIdx = virt.sepIdx;
              var pinnedCount = virt.pinnedCount;
              var unpinnedCount = virt.unpinnedCount;
              var lastPinnedSec = virt.lastPinnedSec;

              var origSectionSize = ldp.sectionSize;
              var origItemSize = ldp.itemSize;
              var origRenderSection = ldp.renderSection;
              var origRenderItem = ldp.renderItem;
              var origGetRecyclerKey = ldp.getRecyclerKey;
              var origRenderAccessory = ldp.renderAccessory;
              var origGetAnchorIdFromIndex = ldp.getAnchorIdFromIndex;
              var origGetAnchorIndexFromId = ldp.getAnchorIndexFromId;

              var newInitSec = ldp.initialScrollSection;
              if (typeof newInitSec === "number") {
                newInitSec = origToVirtual[newInitSec] !== undefined ? origToVirtual[newInitSec] : 0;
              }

              var nextLdp = Object.assign({}, ldp, {
                sections: virt.newSections,
                initialScrollSection: newInitSec,
                sectionSize: function (s) {
                  var origS = vMap[s];
                  if (origS === undefined) return 0;
                  return origSectionSize ? origSectionSize(origS) : 0;
                },
                itemSize: function (s, r) {
                  if (s === sepIdx && r === 0) return 30;
                  var origS = vMap[s];
                  if (origS === undefined) return 0;
                  return origItemSize ? origItemSize(origS, r) : 60;
                },
                renderSection: function (s) {
                  var origS = vMap[s];
                  if (origS === undefined) return null;
                  return origRenderSection ? origRenderSection(origS) : null;
                },
                renderItem: function (s, r) {
                  if (s === sepIdx && r === 0) {
                    return React.createElement(DcModCollapseBar, {
                      collapsed: state.unpinnedCollapsed,
                      unpinnedCount: unpinnedCount,
                    });
                  }
                  var origS = vMap[s];
                  if (origS === undefined) return null;
                  var el = origRenderItem ? origRenderItem(origS, r) : null;
                  if (!el) return el;

                  // Visual divider between pinned & unpinned servers (0dp extra height!)
                  if (s === lastPinnedSec && r === 0) {
                    return React.createElement(
                      View,
                      { style: { width: "100%", position: "relative" } },
                      el,
                      React.createElement(View, {
                        pointerEvents: "none",
                        style: {
                          position: "absolute",
                          bottom: 0,
                          left: 16,
                          right: 16,
                          height: 2,
                          borderRadius: 1,
                          backgroundColor: "#5865F2",
                        },
                      })
                    );
                  }

                  // Subtle pin indicator dot on pinned servers (0dp extra height!)
                  if (pinnedCount > 0 && s > sepIdx && s <= lastPinnedSec && r === 0) {
                    return React.createElement(
                      View,
                      { style: { width: "100%", position: "relative" } },
                      el,
                      React.createElement(View, {
                        pointerEvents: "none",
                        style: {
                          position: "absolute",
                          top: 3,
                          right: 11,
                          width: 7,
                          height: 7,
                          borderRadius: 3.5,
                          backgroundColor: "#5865F2",
                          borderWidth: 1,
                          borderColor: "#1E1F22",
                        },
                      })
                    );
                  }

                  return el;
                },
                getRecyclerKey: function (type, s, r) {
                  if (s === sepIdx && r === 0) return "dc_mod_collapse_bar";
                  var origS = vMap[s];
                  if (origS === undefined) return "dc_mod_empty_" + s;
                  return origGetRecyclerKey ? origGetRecyclerKey(type, origS, r) : undefined;
                },
                renderAccessory: origRenderAccessory
                  ? function (s) {
                      var origS = vMap[s];
                      if (origS === undefined) return null;
                      return origRenderAccessory(origS);
                    }
                  : origRenderAccessory,
                getAnchorIdFromIndex: origGetAnchorIdFromIndex
                  ? function (s, r) {
                      var origS = vMap[s];
                      if (origS === undefined) return undefined;
                      return origGetAnchorIdFromIndex(origS, r);
                    }
                  : origGetAnchorIdFromIndex,
                getAnchorIndexFromId: origGetAnchorIndexFromId
                  ? function (id) {
                      var origIdx = origGetAnchorIndexFromId(id);
                      if (origIdx && typeof origIdx.section === "number") {
                        var mapped = origToVirtual[origIdx.section];
                        return mapped !== undefined ? { section: mapped, item: origIdx.item } : undefined;
                      }
                      return origIdx;
                    }
                  : origGetAnchorIndexFromId,
              });

              res = Object.assign({}, res, { listDataProps: nextLdp });
            }
          }
        } catch (e) {
          warn("useGuildsBarProps patch error: " + e);
        }
        return res;
      };
      patched.guildsBar = true;
      log("Patched useGuildsBarProps (module " + propsMod.id + ")");
    }
  }

  // =========================================================================
  // 5. Feature 4: Force Show Mutual Friends / Mutual Servers Entry
  // =========================================================================
  var lastMutualFetchTs = Object.create(null);

  function getLocalGuildsCacheForActiveAccount() {
    return getAccountBucket().localGuildsCache;
  }

  function loadLocalGuildsCache() {
    // Hydrated synchronously from INIT_STORE.perAccount[activeUserId]
  }

  function saveLocalGuildsCacheEntry(uid, total, guilds) {
    try {
      var cache = getLocalGuildsCacheForActiveAccount();
      cache[String(uid)] = {
        ts: Date.now(),
        total: total || 0,
        guilds: Array.isArray(guilds) ? guilds : [],
      };
      persistAllToNativeFile(false);
    } catch (_) {}
  }

  function formatCacheTime(ts) {
    if (!ts) return "";
    try {
      var d = new Date(ts);
      var pad = function (n) {
        return n < 10 ? "0" + n : String(n);
      };
      return (
        d.getFullYear() +
        "/" +
        pad(d.getMonth() + 1) +
        "/" +
        pad(d.getDate()) +
        " " +
        pad(d.getHours()) +
        ":" +
        pad(d.getMinutes())
      );
    } catch (_) {
      return "";
    }
  }

  function extractUserIdFromArgs(args) {
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (!a) continue;
      if (typeof a === "string" && /^\d{15,22}$/.test(a)) return a;
      if (typeof a === "object") {
        if (a.user && a.user.id) return String(a.user.id);
        if (a.userId) return String(a.userId);
        if (a.id && /^\d{15,22}$/.test(String(a.id))) return String(a.id);
      }
    }
    return null;
  }

  function setupForceMutuals() {
    if (!CFG.forceMutuals) return;

    var UserStore = findByStoreName("UserStore") || findByProps("getCurrentUser", "getUser");

    function isOtherHumanUser(userId) {
      if (!userId) return false;
      try {
        var me = UserStore && typeof UserStore.getCurrentUser === "function" ? UserStore.getCurrentUser() : null;
        if (me && String(me.id) === String(userId)) return false;
        var u = UserStore && typeof UserStore.getUser === "function" ? UserStore.getUser(userId) : null;
        if (u && u.bot) return false;
      } catch (_) {}
      return true;
    }

    // 5A. Hook useShouldShowMutualInfo -> always show Mutual Friends / Servers entry for other users
    if (!patched.forceMutuals) {
      var mutualInfoMod = findByDisplayNameOrFnName("useShouldShowMutualInfo");
      if (mutualInfoMod) {
        var origShouldShow = mutualInfoMod.exports[mutualInfoMod.key];
        mutualInfoMod.exports[mutualInfoMod.key] = function () {
          var res = origShouldShow.apply(this, arguments);
          try {
            var uid = extractUserIdFromArgs(arguments);
            if (!globalThis.__DC_MOD_LOGGED_MUTUAL_INFO) {
              globalThis.__DC_MOD_LOGGED_MUTUAL_INFO = true;
              log(
                "useShouldShowMutualInfo uid=" +
                  uid +
                  " origRes=" +
                  (res && typeof res === "object" ? JSON.stringify(res) : String(res))
              );
            }
            if (uid && !isOtherHumanUser(uid)) {
              return res;
            }
            if (typeof res === "boolean") {
              return true;
            }
            if (res && typeof res === "object") {
              var out = Object.assign({}, res);
              var ks = Object.keys(out);
              for (var i = 0; i < ks.length; i++) {
                if (typeof out[ks[i]] === "boolean") {
                  out[ks[i]] = true;
                }
              }
              return out;
            }
            return true;
          } catch (e) {
            warn("useShouldShowMutualInfo patch error: " + e);
          }
          return res;
        };
        patched.forceMutuals = true;
        log("Patched useShouldShowMutualInfo (module " + mutualInfoMod.id + ")");
      }
    }

    // 5B. Hook UserProfileMutuals component -> if Discord returns null (e.g. blocked or 0 cached mutuals),
    // render a native-styled clickable entry right in the profile panel that opens our built-in Mutuals Modal!
    if (!patched.mutualsComp) {
      var React = findByProps("createElement", "useState", "useEffect");
      var RN = findByProps("View", "Text", "StyleSheet");
      var mutualsMod =
        findByDisplayNameOrFnName("UserProfileMutuals") ||
        findByDisplayNameOrFnName("UserProfileMutualGuilds");
      var AuthStore = findByStoreName("AuthenticationStore");
      var TokenMod = AuthStore || findByProps("getToken");
      var GuildStore = findByStoreName("GuildStore") || findByProps("getGuild", "getGuilds");
      var ChannelStore = findByStoreName("ChannelStore") || findByProps("getChannel", "getDMFromUserId");
      var GuildMemberStore = findByStoreName("GuildMemberStore") || findByProps("getMember", "getMembers");
      var RelationshipStore = findByStoreName("RelationshipStore") || findByProps("isFriend", "isBlocked");
      var UserProfileStore =
        findByStoreName("UserProfileStore") || findByProps("getMutualFriends", "getMutualGuilds");
      var MemberRequester = findByProps("requestMembersById") || findByProps("requestGuildMembers");
      var FluxDisp =
        findByProps("_interceptors", "dispatch", "subscribe") ||
        findByProps("dispatch", "subscribe", "register");
      var ActionSheetCtrl = findByProps("hideActionSheet");

      function hideDiscordSheets() {
        try {
          if (ActionSheetCtrl && typeof ActionSheetCtrl.hideActionSheet === "function") {
            ActionSheetCtrl.hideActionSheet();
          }
        } catch (_) {}
      }

      function openUserProfileById(targetUid) {
        if (!targetUid) return;
        try {
          var showMod = findByDisplayNameOrFnName("showUserProfileActionSheet");
          hideDiscordSheets();
          setTimeout(function () {
            try {
              if (showMod && typeof showMod.exports[showMod.key] === "function") {
                showMod.exports[showMod.key]({ userId: String(targetUid) });
                return;
              }
              var propMod = findByProps("showUserProfileActionSheet") || findByProps("showUserProfile");
              if (propMod && typeof propMod.showUserProfileActionSheet === "function") {
                propMod.showUserProfileActionSheet({ userId: String(targetUid) });
              } else if (propMod && typeof propMod.showUserProfile === "function") {
                propMod.showUserProfile({ userId: String(targetUid) });
              }
            } catch (e) {
              warn("openUserProfileById invoke error: " + e);
            }
          }, 150);
        } catch (e) {
          warn("openUserProfileById error: " + e);
        }
      }

      function navigateToGuildById(gid) {
        if (!gid) return;
        try {
          var sGid = String(gid);
          hideDiscordSheets();
          var SelectedChannelStore =
            findByStoreName("SelectedChannelStore") || findByProps("getChannelId", "getLastSelectedChannelId");
          var GuildChannelStore =
            findByStoreName("GuildChannelStore") || findByProps("getDefaultChannel", "getChannels");

          var chanId = null;
          try {
            if (SelectedChannelStore && typeof SelectedChannelStore.getChannelId === "function") {
              chanId = SelectedChannelStore.getChannelId(sGid);
            }
            if (!chanId && GuildChannelStore && typeof GuildChannelStore.getDefaultChannel === "function") {
              var defCh = GuildChannelStore.getDefaultChannel(sGid);
              if (defCh && defCh.id) chanId = String(defCh.id);
            }
          } catch (_) {}

          // Ensure module 18628 is loaded if available
          try {
            var r = globalThis.__r;
            if (typeof r === "function") r(18628);
          } catch (_) {}

          var navGuildMod = findByDisplayNameOrFnName("transitionGuildsBarToGuildOrOpenSelectedChannel");
          var navUtils = findByProps("transitionTo", "transitionToGuild") || findByProps("transitionTo", "replaceWith");
          var selGuildProp = findByProps("selectGuild");
          var RNNav = findByProps("View", "Text", "Linking");
          var LinkingNav = RNNav && RNNav.Linking;

          setTimeout(function () {
            try {
              var navigated = false;
              // 1. Official NavigationUtils.transitionTo (works from ANY screen including DMs/Profile!)
              if (navUtils && typeof navUtils.transitionTo === "function") {
                navUtils.transitionTo("/channels/" + sGid + (chanId ? "/" + chanId : ""));
                navigated = true;
              }
              // 2. Discord 359.24's GuildsBar server tap handler (module 18628)
              if (navGuildMod && typeof navGuildMod.exports[navGuildMod.key] === "function") {
                navGuildMod.exports[navGuildMod.key](sGid);
                navigated = true;
              }
              if (!navigated && selGuildProp && typeof selGuildProp.selectGuild === "function") {
                selGuildProp.selectGuild(sGid);
                navigated = true;
              }
              if (FluxDisp && typeof FluxDisp.dispatch === "function") {
                FluxDisp.dispatch({
                  type: "CHANNEL_SELECT",
                  guildId: sGid,
                  channelId: chanId || null,
                });
              }
              if (!navigated && LinkingNav && typeof LinkingNav.openURL === "function") {
                LinkingNav.openURL("discord://-/channels/" + sGid + (chanId ? "/" + chanId : "")).catch(function () {});
              }
            } catch (e) {
              warn("navigateToGuildById invoke error: " + e);
            }
          }, 180);
        } catch (e) {
          warn("navigateToGuildById error: " + e);
        }
      }

      function jumpToGuildMessage(gid, channelId, messageId) {
        if (!channelId) return;
        try {
          var sGid = gid ? String(gid) : "@me";
          var sCh = String(channelId);
          var sMsg = messageId ? String(messageId) : null;
          hideDiscordSheets();

          var navUtils = findByProps("transitionTo", "transitionToGuild") || findByProps("transitionTo", "replaceWith");
          var jumpMod = findByProps("jumpToMessage", "fetchMessages") || findByProps("jumpToMessage");
          var RNNav = findByProps("View", "Text", "Linking");
          var LinkingNav = RNNav && RNNav.Linking;

          setTimeout(function () {
            try {
              var path = "/channels/" + sGid + "/" + sCh + (sMsg ? "/" + sMsg : "");
              var navigated = false;
              if (navUtils && typeof navUtils.transitionTo === "function") {
                navUtils.transitionTo(path);
                navigated = true;
              } else if (navUtils && typeof navUtils.transitionToGuild === "function") {
                navUtils.transitionToGuild(sGid, sCh, sMsg || undefined);
                navigated = true;
              }
              if (FluxDisp && typeof FluxDisp.dispatch === "function") {
                FluxDisp.dispatch({
                  type: "CHANNEL_SELECT",
                  guildId: sGid === "@me" ? null : sGid,
                  channelId: sCh,
                  messageId: sMsg || undefined,
                });
              }
              if (jumpMod && typeof jumpMod.jumpToMessage === "function" && sMsg) {
                setTimeout(function () {
                  try {
                    jumpMod.jumpToMessage({
                      channelId: sCh,
                      messageId: sMsg,
                      flash: true,
                      jumpType: "ANIMATED",
                    });
                  } catch (_) {}
                }, 220);
                navigated = true;
              }
              if (!navigated && LinkingNav && typeof LinkingNav.openURL === "function") {
                LinkingNav.openURL("discord://-" + path).catch(function () {});
              }
            } catch (e) {
              warn("jumpToGuildMessage invoke error: " + e);
            }
          }, 180);
        } catch (e) {
          warn("jumpToGuildMessage error: " + e);
        }
      }

      function searchGuildMessagesRaw(gid, authorId, offset, attempt) {
        attempt = attempt || 0;
        var token = TokenMod && typeof TokenMod.getToken === "function" ? TokenMod.getToken() : null;
        if (!token) return Promise.reject(new Error("無法取得 Token"));
        var url =
          "https://discord.com/api/v9/guilds/" +
          gid +
          "/messages/search?author_id=" +
          authorId +
          "&sort_by=timestamp&sort_order=desc" +
          (offset ? "&offset=" + offset : "");
        return fetch(url, {
          method: "GET",
          headers: {
            Authorization: token,
            "Content-Type": "application/json",
          },
        }).then(function (res) {
          if ((res.status === 202 || res.status === 429) && attempt < 3) {
            return res
              .json()
              .catch(function () {
                return {};
              })
              .then(function (body) {
                var waitMs = Math.min(4000, Math.max(800, Math.ceil(((body && body.retry_after) || 1.2) * 1000)));
                return new Promise(function (resolve) {
                  setTimeout(function () {
                    resolve(searchGuildMessagesRaw(gid, authorId, offset, attempt + 1));
                  }, waitMs);
                });
              });
          }
          if (!res.ok) {
            return { total_results: 0, messages: [], errorStatus: res.status };
          }
          return res.json();
        });
      }

      var publicMsgScanCache = Object.create(null);
      var mutualFriendsProbeCache = Object.create(null);

      function scopedCacheKey(targetUid) {
        return getActiveUserId() + ":" + String(targetUid);
      }

      function hasApiMutualGuilds(uid) {
        try {
          var mg =
            UserProfileStore && typeof UserProfileStore.getMutualGuilds === "function"
              ? UserProfileStore.getMutualGuilds(uid)
              : null;
          return Array.isArray(mg) && mg.length > 0;
        } catch (_) {
          return false;
        }
      }

      function hasLocalMatchedGuild(uid) {
        try {
          var ce = getLocalGuildsCacheForActiveAccount()[String(uid)];
          if (ce && Array.isArray(ce.guilds) && ce.guilds.length > 0) return true;
          var allG = GuildStore && typeof GuildStore.getGuilds === "function" ? GuildStore.getGuilds() : {};
          var ks = Object.keys(allG || {});
          for (var i = 0; i < ks.length; i++) {
            if (
              GuildMemberStore &&
              typeof GuildMemberStore.getMember === "function" &&
              GuildMemberStore.getMember(ks[i], uid)
            ) {
              return true;
            }
          }
        } catch (_) {}
        return false;
      }

      function checkPreciseBlockedSync(uid, originallyHidden) {
        try {
          if (!uid || !isOtherHumanUser(uid)) return false;
          if (RelationshipStore && typeof RelationshipStore.isFriend === "function") {
            if (RelationshipStore.isFriend(uid)) return false;
          }
          if (!hasApiMutualGuilds(uid) && hasLocalMatchedGuild(uid)) {
            return true;
          }
          if (originallyHidden && mutualFriendsProbeCache[scopedCacheKey(uid)] > 0) {
            return true;
          }
          return false;
        } catch (_) {
          return false;
        }
      }

      function discordApiGet(path) {
        try {
          var token = TokenMod && typeof TokenMod.getToken === "function" ? TokenMod.getToken() : null;
          if (!token) {
            return Promise.reject(new Error("無法取得 Discord Token"));
          }
          return fetch("https://discord.com/api/v9" + path, {
            method: "GET",
            headers: {
              Authorization: token,
              "Content-Type": "application/json",
            },
          }).then(function (res) {
            if (!res.ok) {
              return res.text().then(function (t) {
                throw new Error("HTTP " + res.status + ": " + String(t || "").slice(0, 80));
              });
            }
            return res.json();
          });
        } catch (e) {
          return Promise.reject(e);
        }
      }

      if (React && RN && mutualsMod) {
        var origMutualsComp = mutualsMod.exports[mutualsMod.key];
        var View = RN.View;
        var Text = RN.Text;
        var Pressable = RN.Pressable || RN.TouchableOpacity;
        var Modal = RN.Modal;
        var ScrollView = RN.ScrollView;
        var Image = RN.Image;
        var ActivityIndicator = RN.ActivityIndicator;

        function getAvatarUrl(u) {
          if (!u || !u.id) return null;
          if (u.avatar) {
            var ext = String(u.avatar).indexOf("a_") === 0 ? "gif" : "png";
            return "https://cdn.discordapp.com/avatars/" + u.id + "/" + u.avatar + "." + ext + "?size=80";
          }
          var idx = 0;
          try {
            idx = Number(BigInt(u.id) >> BigInt(22)) % 6;
          } catch (_) {}
          return "https://cdn.discordapp.com/embed/avatars/" + idx + ".png";
        }

        function getGuildIconUrl(g) {
          if (!g || !g.id || !g.icon) return null;
          var ext = String(g.icon).indexOf("a_") === 0 ? "gif" : "png";
          return "https://cdn.discordapp.com/icons/" + g.id + "/" + g.icon + "." + ext + "?size=80";
        }

        function DcModPublicMessagesButton(btnProps) {
          var uid = btnProps.uid;
          var modalState = React.useState(false);
          var visible = modalState[0];
          var setVisible = modalState[1];

          var summaryState = React.useState({
            scanning: false,
            scanned: 0,
            total: 0,
            results: [],
            scannedAt: 0,
            error: null,
          });
          var summary = summaryState[0];
          var setSummary = summaryState[1];

          // Selected server for View 2 (search results inside that server)
          var detailState = React.useState(null);
          var detail = detailState[0];
          var setDetail = detailState[1];

          var collectMutualGuilds = function () {
            loadLocalGuildsCache();
            var map = Object.create(null);
            var addG = function (gid) {
              if (!gid) return;
              var id = String(gid);
              if (map[id]) return;
              var gObj = GuildStore && typeof GuildStore.getGuild === "function" ? GuildStore.getGuild(id) : null;
              map[id] = {
                id: id,
                name: (gObj && gObj.name) || ("Server " + id),
                iconUrl: getGuildIconUrl(gObj),
              };
            };
            // 1. UserProfileStore mutual guilds
            try {
              var mg =
                UserProfileStore && typeof UserProfileStore.getMutualGuilds === "function"
                  ? UserProfileStore.getMutualGuilds(uid)
                  : null;
              if (Array.isArray(mg)) {
                for (var i = 0; i < mg.length; i++) {
                  addG(mg[i] && (mg[i].id || (mg[i].guild && mg[i].guild.id)));
                }
              }
            } catch (_) {}
            // 2. Local scan cache (per active account, strictly filtered to guilds the CURRENT account is actually in!)
            var ce = getLocalGuildsCacheForActiveAccount()[String(uid)];
            if (ce && Array.isArray(ce.guilds)) {
              for (var j = 0; j < ce.guilds.length; j++) {
                var cgid = ce.guilds[j] && ce.guilds[j].id;
                if (cgid && GuildStore && typeof GuildStore.getGuild === "function" && GuildStore.getGuild(String(cgid))) {
                  addG(cgid);
                }
              }
            }
            // 3. Cached GuildMemberStore hits
            try {
              var allG = GuildStore && typeof GuildStore.getGuilds === "function" ? GuildStore.getGuilds() : {};
              var gks = Object.keys(allG || {});
              for (var k = 0; k < gks.length; k++) {
                if (
                  GuildMemberStore &&
                  typeof GuildMemberStore.getMember === "function" &&
                  GuildMemberStore.getMember(gks[k], uid)
                ) {
                  addG(gks[k]);
                }
              }
            } catch (_) {}
            return Object.keys(map).map(function (k) {
              return map[k];
            });
          };

          var extractFlatMessages = function (resp) {
            var out = [];
            var groups = (resp && resp.messages) || [];
            for (var i = 0; i < groups.length; i++) {
              var grp = groups[i];
              if (!Array.isArray(grp)) continue;
              // Discord search API returns an array of context messages per hit; find the hit or author match
              var hit = null;
              for (var j = 0; j < grp.length; j++) {
                if (grp[j] && grp[j].hit) {
                  hit = grp[j];
                  break;
                }
              }
              if (!hit) hit = grp[0];
              if (hit && hit.id) {
                var ch =
                  ChannelStore && typeof ChannelStore.getChannel === "function"
                    ? ChannelStore.getChannel(hit.channel_id)
                    : null;
                out.push({
                  id: String(hit.id),
                  channelId: String(hit.channel_id || ""),
                  channelName: (ch && ch.name) || hit.channel_id || "未知頻道",
                  content: hit.content || "",
                  timestamp: hit.timestamp || "",
                  tsMs: hit.timestamp ? Date.parse(hit.timestamp) || 0 : 0,
                  attachCount: Array.isArray(hit.attachments) ? hit.attachments.length : 0,
                });
              }
            }
            return out;
          };

          var runPublicMessageScan = function (forceRescan) {
            setVisible(true);
            setDetail(null);

            var cached = publicMsgScanCache[scopedCacheKey(uid)];
            if (!forceRescan && cached && Array.isArray(cached.results)) {
              setSummary({
                scanning: false,
                scanned: cached.total,
                total: cached.total,
                results: cached.results,
                scannedAt: cached.scannedAt,
                error: null,
              });
              return;
            }

            var guilds = collectMutualGuilds();
            if (guilds.length === 0) {
              setSummary({
                scanning: false,
                scanned: 0,
                total: 0,
                results: [],
                scannedAt: 0,
                error: "目前沒有已知的共同服務器，請先到「共同服務器」執行本地確認共同服務器。",
              });
              return;
            }

            setSummary({
              scanning: true,
              scanned: 0,
              total: guilds.length,
              results: [],
              scannedAt: 0,
              error: null,
            });

            var acc = [];
            var idx = 0;
            var scanNext = function () {
              if (idx >= guilds.length) {
                acc.sort(function (a, b) {
                  if (b.lastTsMs !== a.lastTsMs) return b.lastTsMs - a.lastTsMs;
                  return b.totalResults - a.totalResults;
                });
                var nowTs = Date.now();
                publicMsgScanCache[scopedCacheKey(uid)] = {
                  total: guilds.length,
                  results: acc.slice(),
                  scannedAt: nowTs,
                };
                setSummary({
                  scanning: false,
                  scanned: guilds.length,
                  total: guilds.length,
                  results: acc.slice(),
                  scannedAt: nowTs,
                  error: null,
                });
                return;
              }

              var g = guilds[idx];
              idx++;
              searchGuildMessagesRaw(g.id, uid, 0, 0)
                .then(function (resp) {
                  var msgs = extractFlatMessages(resp);
                  var totalRes = typeof resp.total_results === "number" ? resp.total_results : msgs.length;
                  var lastMsg = msgs.length > 0 ? msgs[0] : null;
                  acc.push({
                    guildId: g.id,
                    guildName: g.name,
                    iconUrl: g.iconUrl,
                    totalResults: totalRes,
                    lastTsMs: lastMsg ? lastMsg.tsMs : 0,
                    lastPreview: lastMsg ? lastMsg.content : "",
                    initialMessages: msgs,
                  });
                })
                .catch(function () {
                  acc.push({
                    guildId: g.id,
                    guildName: g.name,
                    iconUrl: g.iconUrl,
                    totalResults: 0,
                    lastTsMs: 0,
                    lastPreview: "",
                    initialMessages: [],
                  });
                })
                .then(function () {
                  var sortedSoFar = acc.slice().sort(function (a, b) {
                    if (b.lastTsMs !== a.lastTsMs) return b.lastTsMs - a.lastTsMs;
                    return b.totalResults - a.totalResults;
                  });
                  setSummary({
                    scanning: true,
                    scanned: idx,
                    total: guilds.length,
                    results: sortedSoFar,
                    scannedAt: 0,
                    error: null,
                  });
                  setTimeout(scanNext, 420);
                });
            };

            scanNext();
          };

          var openServerDetail = function (item) {
            setDetail({
              guildId: item.guildId,
              guildName: item.guildName,
              totalResults: item.totalResults,
              messages: item.initialMessages ? item.initialMessages.slice() : [],
              loadingMore: false,
            });
          };

          var loadMoreDetail = function () {
            if (!detail || detail.loadingMore) return;
            var curOffset = detail.messages.length;
            setDetail(function (prev) {
              return prev ? Object.assign({}, prev, { loadingMore: true }) : prev;
            });
            searchGuildMessagesRaw(detail.guildId, uid, curOffset, 0)
              .then(function (resp) {
                var more = extractFlatMessages(resp);
                setDetail(function (prev) {
                  if (!prev) return prev;
                  return Object.assign({}, prev, {
                    messages: prev.messages.concat(more),
                    loadingMore: false,
                  });
                });
              })
              .catch(function () {
                setDetail(function (prev) {
                  return prev ? Object.assign({}, prev, { loadingMore: false }) : prev;
                });
              });
          };

          return React.createElement(
            View,
            null,
            React.createElement(
              Pressable,
              {
                onPress: function () {
                  runPublicMessageScan(false);
                },
                style: function (ps) {
                  return {
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    backgroundColor: "rgba(88, 101, 242, 0.14)",
                    borderWidth: 1,
                    borderColor: "rgba(88, 101, 242, 0.45)",
                    borderRadius: 12,
                    paddingVertical: 11,
                    paddingHorizontal: 14,
                    marginHorizontal: 16,
                    marginVertical: 5,
                    opacity: ps && ps.pressed ? 0.7 : 1,
                  };
                },
              },
              React.createElement(
                Text,
                { style: { color: "#C9CDFB", fontSize: 14, fontWeight: "600" } },
                "🔍 掃描公開留言"
              ),
              React.createElement(
                Text,
                { style: { color: "#949BA4", fontSize: 16, fontWeight: "600" } },
                "›"
              )
            ),
            Modal
              ? React.createElement(
                  Modal,
                  {
                    visible: visible,
                    transparent: true,
                    animationType: "slide",
                    onRequestClose: function () {
                      if (detail) setDetail(null);
                      else setVisible(false);
                    },
                  },
                  React.createElement(
                    View,
                    {
                      style: {
                        flex: 1,
                        backgroundColor: "rgba(0,0,0,0.65)",
                        justifyContent: "flex-end",
                      },
                    },
                    React.createElement(Pressable, {
                      style: { flex: 1 },
                      onPress: function () {
                        setVisible(false);
                      },
                    }),
                    React.createElement(
                      View,
                      {
                        style: {
                          backgroundColor: "#1E1F22",
                          borderTopLeftRadius: 20,
                          borderTopRightRadius: 20,
                          maxHeight: "82%",
                          minHeight: 360,
                          paddingTop: 14,
                          paddingBottom: 24,
                        },
                      },
                      // Modal Header
                      React.createElement(
                        View,
                        {
                          style: {
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingHorizontal: 18,
                            paddingBottom: 12,
                          },
                        },
                        detail
                          ? React.createElement(
                              Pressable,
                              {
                                onPress: function () {
                                  setDetail(null);
                                },
                                hitSlop: 10,
                                style: { marginRight: 10 },
                              },
                              React.createElement(
                                Text,
                                { style: { color: "#5865F2", fontSize: 14, fontWeight: "700" } },
                                "← 返回"
                              )
                            )
                          : null,
                        React.createElement(
                          Text,
                          {
                            numberOfLines: 1,
                            style: { color: "#FFFFFF", fontSize: 16, fontWeight: "700", flex: 1 },
                          },
                          detail
                            ? detail.guildName + " (" + detail.totalResults + " 則)"
                            : "公開留言掃描"
                        ),
                        React.createElement(
                          Pressable,
                          {
                            onPress: function () {
                              setVisible(false);
                            },
                            hitSlop: 10,
                          },
                          React.createElement(
                            Text,
                            { style: { color: "#949BA4", fontSize: 18, fontWeight: "700" } },
                            "✕"
                          )
                        )
                      ),
                      // View 2: Single Server Search Results
                      detail
                        ? React.createElement(
                            ScrollView,
                            { style: { paddingHorizontal: 16 } },
                            detail.messages.length === 0
                              ? React.createElement(
                                  Text,
                                  {
                                    style: {
                                      color: "#949BA4",
                                      fontSize: 14,
                                      textAlign: "center",
                                      paddingVertical: 32,
                                    },
                                  },
                                  "此服務器中沒有可見的公開留言"
                                )
                              : detail.messages.map(function (m, mi) {
                                  return React.createElement(
                                    Pressable,
                                    {
                                      key: m.id || String(mi),
                                      onPress: function () {
                                        setVisible(false);
                                        jumpToGuildMessage(detail.guildId, m.channelId, m.id);
                                      },
                                      style: function (ps) {
                                        return {
                                          backgroundColor: "#2B2D31",
                                          borderRadius: 10,
                                          padding: 11,
                                          marginBottom: 8,
                                          opacity: ps && ps.pressed ? 0.7 : 1,
                                        };
                                      },
                                    },
                                    React.createElement(
                                      View,
                                      {
                                        style: {
                                          flexDirection: "row",
                                          justifyContent: "space-between",
                                          marginBottom: 4,
                                        },
                                      },
                                      React.createElement(
                                        Text,
                                        {
                                          numberOfLines: 1,
                                          style: { color: "#949BA4", fontSize: 11, fontWeight: "600", flex: 1 },
                                        },
                                        "#" + m.channelName
                                      ),
                                      React.createElement(
                                        Text,
                                        { style: { color: "#80848E", fontSize: 11 } },
                                        formatCacheTime(m.tsMs)
                                      )
                                    ),
                                    React.createElement(
                                      Text,
                                      { style: { color: "#DBDEE1", fontSize: 14 } },
                                      m.content || (m.attachCount > 0 ? "[附件 x" + m.attachCount + "]" : "[無文字內容]")
                                    ),
                                    m.content && m.attachCount > 0
                                      ? React.createElement(
                                          Text,
                                          { style: { color: "#5865F2", fontSize: 11, marginTop: 3 } },
                                          "[附件 x" + m.attachCount + "]"
                                        )
                                      : null
                                  );
                                }),
                            detail.messages.length < detail.totalResults
                              ? React.createElement(
                                  Pressable,
                                  {
                                    onPress: loadMoreDetail,
                                    style: {
                                      backgroundColor: "#5865F2",
                                      borderRadius: 10,
                                      paddingVertical: 10,
                                      alignItems: "center",
                                      marginVertical: 8,
                                    },
                                  },
                                  React.createElement(
                                    Text,
                                    { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" } },
                                    detail.loadingMore
                                      ? "載入中..."
                                      : "載入更多 (" + detail.messages.length + " / " + detail.totalResults + ")"
                                  )
                                )
                              : null
                          )
                        : // View 1: Server Summary List
                          React.createElement(
                            View,
                            { style: { flex: 1 } },
                            React.createElement(
                              View,
                              { style: { paddingHorizontal: 16, marginBottom: 10 } },
                              summary.scannedAt
                                ? React.createElement(
                                    Text,
                                    {
                                      style: {
                                        color: "#949BA4",
                                        fontSize: 11,
                                        textAlign: "center",
                                        marginBottom: 6,
                                      },
                                    },
                                    "上次掃描：" + formatCacheTime(summary.scannedAt)
                                  )
                                : null,
                              React.createElement(
                                Pressable,
                                {
                                  onPress: function () {
                                    if (!summary.scanning) runPublicMessageScan(true);
                                  },
                                  style: {
                                    backgroundColor: summary.scanning ? "#4E5058" : "#5865F2",
                                    borderRadius: 10,
                                    paddingVertical: 9,
                                    alignItems: "center",
                                  },
                                },
                                React.createElement(
                                  Text,
                                  { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" } },
                                  summary.scanning
                                    ? "掃描服務器公開留言中 (" + summary.scanned + " / " + summary.total + ")..."
                                    : "🔄 重新掃描公開留言"
                                )
                              )
                            ),
                            React.createElement(
                              ScrollView,
                              { style: { paddingHorizontal: 16 } },
                              summary.error
                                ? React.createElement(
                                    Text,
                                    {
                                      style: {
                                        color: "#F0B232",
                                        fontSize: 13,
                                        textAlign: "center",
                                        paddingVertical: 28,
                                      },
                                    },
                                    summary.error
                                  )
                                : summary.results.map(function (r, ri) {
                                    return React.createElement(
                                      Pressable,
                                      {
                                        key: r.guildId || String(ri),
                                        onPress: function () {
                                          openServerDetail(r);
                                        },
                                        style: function (ps) {
                                          return {
                                            flexDirection: "row",
                                            alignItems: "center",
                                            paddingVertical: 10,
                                            borderBottomWidth: 1,
                                            borderBottomColor: "#2B2D31",
                                            opacity: ps && ps.pressed ? 0.7 : 1,
                                          };
                                        },
                                      },
                                      r.iconUrl && Image
                                        ? React.createElement(Image, {
                                            source: { uri: r.iconUrl },
                                            style: {
                                              width: 40,
                                              height: 40,
                                              borderRadius: 12,
                                              backgroundColor: "#2B2D31",
                                              marginRight: 12,
                                            },
                                          })
                                        : React.createElement(
                                            View,
                                            {
                                              style: {
                                                width: 40,
                                                height: 40,
                                                borderRadius: 12,
                                                backgroundColor: "#5865F2",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                marginRight: 12,
                                              },
                                            },
                                            React.createElement(
                                              Text,
                                              { style: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 } },
                                              String(r.guildName || "?").slice(0, 1).toUpperCase()
                                            )
                                          ),
                                      React.createElement(
                                        View,
                                        { style: { flex: 1 } },
                                        React.createElement(
                                          Text,
                                          {
                                            numberOfLines: 1,
                                            style: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
                                          },
                                          r.guildName
                                        ),
                                        React.createElement(
                                          Text,
                                          {
                                            numberOfLines: 1,
                                            style: {
                                              color: r.totalResults > 0 ? "#B5BAC1" : "#80848E",
                                              fontSize: 12,
                                              marginTop: 2,
                                            },
                                          },
                                          r.totalResults > 0
                                            ? "共 " +
                                                r.totalResults +
                                                " 則 · 最後：" +
                                                (r.lastTsMs ? formatCacheTime(r.lastTsMs) : "未知")
                                            : "0 則公開留言"
                                        )
                                      ),
                                      React.createElement(
                                        Text,
                                        { style: { color: "#949BA4", fontSize: 16, fontWeight: "600" } },
                                        "›"
                                      )
                                    );
                                  })
                            )
                          )
                    )
                  )
                )
              : null
          );
        }

        function DcModMutualsEntry(entryProps) {
          var uid = entryProps.uid;
          var activeUid = getActiveUserId();
          var originallyHidden = !!entryProps.originallyHidden;
          var hideDefaultButton = !!entryProps.hideDefaultButton;

          var blockedState = React.useState(function () {
            return CFG.blockedWarn && checkPreciseBlockedSync(uid, originallyHidden);
          });
          var possiblyBlocked = blockedState[0];
          var setPossiblyBlocked = blockedState[1];

          // Precisely probe /users/{id}/relationships once when native mutuals entry was hidden
          React.useEffect(
            function () {
              if (!CFG.blockedWarn || !uid || !isOtherHumanUser(uid)) return;
              if (RelationshipStore && typeof RelationshipStore.isFriend === "function" && RelationshipStore.isFriend(uid)) {
                setPossiblyBlocked(false);
                return;
              }
              if (checkPreciseBlockedSync(uid, originallyHidden)) {
                setPossiblyBlocked(true);
                return;
              }
              var probeKey = scopedCacheKey(uid);
              if (originallyHidden && mutualFriendsProbeCache[probeKey] === undefined) {
                mutualFriendsProbeCache[probeKey] = -1; // in-flight
                discordApiGet("/users/" + uid + "/relationships")
                  .then(function (body) {
                    var cnt = Array.isArray(body) ? body.length : 0;
                    mutualFriendsProbeCache[probeKey] = cnt;
                    if (cnt > 0) {
                      setPossiblyBlocked(true);
                    }
                  })
                  .catch(function () {
                    mutualFriendsProbeCache[probeKey] = 0;
                  });
              }
            },
            [uid, activeUid, originallyHidden]
          );

          var openState = React.useState(false);
          var visible = openState[0];
          var setVisible = openState[1];

          var tabState = React.useState("friends");
          var activeTab = tabState[0];
          var setActiveTab = tabState[1];

          var dataState = React.useState({
            loading: false,
            friends: [],
            guilds: [],
            error: null,
          });
          var data = dataState[0];
          var setData = dataState[1];

          var scanState = React.useState(function () {
            var ce = getLocalGuildsCacheForActiveAccount()[String(uid)] || null;
            if (ce && Array.isArray(ce.guilds)) {
              return {
                scanning: false,
                done: true,
                scanned: ce.total || 0,
                total: ce.total || 0,
                found: ce.guilds.length,
                cachedAt: ce.ts || 0,
              };
            }
            return {
              scanning: false,
              done: false,
              scanned: 0,
              total: 0,
              found: 0,
              cachedAt: 0,
            };
          });
          var scan = scanState[0];
          var setScan = scanState[1];

          React.useEffect(
            function () {
              var ce = getLocalGuildsCacheForActiveAccount()[String(uid)] || null;
              if (ce && Array.isArray(ce.guilds)) {
                setScan({
                  scanning: false,
                  done: true,
                  scanned: ce.total || 0,
                  total: ce.total || 0,
                  found: ce.guilds.length,
                  cachedAt: ce.ts || 0,
                });
              } else {
                setScan({
                  scanning: false,
                  done: false,
                  scanned: 0,
                  total: 0,
                  found: 0,
                  cachedAt: 0,
                });
              }
              setData({ loading: false, friends: [], guilds: [], error: null });
            },
            [uid, activeUid]
          );

          var loadMutuals = function (initialTab) {
            if (initialTab) setActiveTab(initialTab);
            setVisible(true);
            loadLocalGuildsCache();

            var cachedEntry = getLocalGuildsCacheForActiveAccount()[String(uid)] || null;
            if (cachedEntry && Array.isArray(cachedEntry.guilds)) {
              setScan({
                scanning: false,
                done: true,
                scanned: cachedEntry.total || 0,
                total: cachedEntry.total || 0,
                found: cachedEntry.guilds.length,
                cachedAt: cachedEntry.ts || 0,
              });
            } else {
              setScan({ scanning: false, done: false, scanned: 0, total: 0, found: 0, cachedAt: 0 });
            }
            setData({
              loading: true,
              friends: [],
              guilds: cachedEntry && Array.isArray(cachedEntry.guilds) ? cachedEntry.guilds : [],
              error: null,
            });

            var cachedFriends = [];
            var cachedGuilds = [];
            try {
              if (UserProfileStore) {
                if (typeof UserProfileStore.getMutualFriends === "function") {
                  var cf = UserProfileStore.getMutualFriends(uid);
                  if (Array.isArray(cf)) cachedFriends = cf;
                }
                if (typeof UserProfileStore.getMutualGuilds === "function") {
                  var cg = UserProfileStore.getMutualGuilds(uid);
                  if (Array.isArray(cg)) cachedGuilds = cg;
                }
              }
            } catch (_) {}

            var pFriends = discordApiGet("/users/" + uid + "/relationships")
              .then(function (body) {
                return Array.isArray(body) ? body : [];
              })
              .catch(function (err) {
                log("mutual friends API err: " + (err && (err.status || err.message || err)));
                return cachedFriends;
              });

            var pProfile = discordApiGet(
              "/users/" + uid + "/profile?with_mutual_guilds=true&with_mutual_friends_count=true"
            )
              .then(function (body) {
                return Array.isArray(body && body.mutual_guilds) ? body.mutual_guilds : cachedGuilds;
              })
              .catch(function (err) {
                log("mutual guilds API err: " + (err && (err.status || err.message || err)));
                return cachedGuilds;
              });

            Promise.all([pFriends, pProfile])
              .then(function (results) {
                var friendsRaw = results[0] || [];
                var guildsRaw = results[1] || [];
                var friends = friendsRaw.map(function (item) {
                  var u = item && item.user ? item.user : item;
                  return {
                    id: String((u && u.id) || ""),
                    displayName: (u && (u.global_name || u.globalName || u.username)) || "Unknown",
                    username: (u && u.username) || "",
                    avatarUrl: getAvatarUrl(u),
                  };
                });
                var guilds = guildsRaw.map(function (item) {
                  var gid = String((item && (item.id || (item.guild && item.guild.id))) || "");
                  var gObj =
                    (item && item.guild) ||
                    (GuildStore && typeof GuildStore.getGuild === "function" ? GuildStore.getGuild(gid) : null);
                  return {
                    id: gid,
                    name: (gObj && gObj.name) || ("Server " + gid),
                    nick: (item && item.nick) || "",
                    iconUrl: getGuildIconUrl(gObj),
                  };
                });
                // Merge cached local scan results (per active account, filtered to guilds currently joined by this account)
                var ce = getLocalGuildsCacheForActiveAccount()[String(uid)];
                if (ce && Array.isArray(ce.guilds) && ce.guilds.length > 0) {
                  var seenGids = Object.create(null);
                  for (var gi = 0; gi < guilds.length; gi++) seenGids[guilds[gi].id] = true;
                  for (var ci = 0; ci < ce.guilds.length; ci++) {
                    var cgItem = ce.guilds[ci];
                    if (
                      cgItem &&
                      cgItem.id &&
                      !seenGids[cgItem.id] &&
                      (!GuildStore || typeof GuildStore.getGuild !== "function" || GuildStore.getGuild(String(cgItem.id)))
                    ) {
                      seenGids[cgItem.id] = true;
                      guilds.push(cgItem);
                    }
                  }
                }
                setData({ loading: false, friends: friends, guilds: guilds, error: null });
              })
              .catch(function (err) {
                setData({
                  loading: false,
                  friends: cachedFriends,
                  guilds: cachedGuilds,
                  error: String(err && err.message ? err.message : err),
                });
              });
          };

          // Local scan across all joined guilds via GuildMemberStore + Gateway GUILD_MEMBERS_REQUEST
          var startLocalGuildScan = function () {
            if (scan.scanning) return;
            try {
              var allGuildsMap =
                GuildStore && typeof GuildStore.getGuilds === "function" ? GuildStore.getGuilds() : {};
              var allGuilds = Object.keys(allGuildsMap || {}).map(function (k) {
                return allGuildsMap[k];
              }).filter(function (g) {
                return g && g.id;
              });

              var total = allGuilds.length;
              if (total === 0) {
                setScan({ scanning: false, done: true, scanned: 0, total: 0, found: 0 });
                return;
              }

              // Start completely fresh on rescan so guilds left or from another account NEVER mix in!
              var foundMap = Object.create(null);

              var addFoundGuild = function (gid, memberObj) {
                var gObj = allGuildsMap[gid] || (GuildStore.getGuild ? GuildStore.getGuild(gid) : null);
                foundMap[gid] = {
                  id: String(gid),
                  name: (gObj && gObj.name) || ("Server " + gid),
                  nick: (memberObj && memberObj.nick) || "",
                  iconUrl: getGuildIconUrl(gObj),
                };
              };

              var syncFoundToUI = function (scannedCnt, isDone) {
                var list = Object.keys(foundMap).map(function (k) {
                  return foundMap[k];
                });
                var tsNow = isDone ? Date.now() : scan.cachedAt || 0;
                if (isDone) {
                  saveLocalGuildsCacheEntry(uid, total, list);
                  // Re-evaluate precise block signal: API had no mutual guilds, yet local scan found >= 1!
                  if (CFG.blockedWarn && list.length > 0 && !hasApiMutualGuilds(uid)) {
                    var isFr =
                      RelationshipStore &&
                      typeof RelationshipStore.isFriend === "function" &&
                      RelationshipStore.isFriend(uid);
                    if (!isFr) setPossiblyBlocked(true);
                  }
                }
                setData(function (prev) {
                  return Object.assign({}, prev, { guilds: list });
                });
                setScan({
                  scanning: !isDone,
                  done: !!isDone,
                  scanned: scannedCnt,
                  total: total,
                  found: list.length,
                  cachedAt: tsNow,
                });
              };

              // Pass 1: Instant local GuildMemberStore cache check
              var toQuery = [];
              for (var i = 0; i < allGuilds.length; i++) {
                var g = allGuilds[i];
                var cachedMem =
                  GuildMemberStore && typeof GuildMemberStore.getMember === "function"
                    ? GuildMemberStore.getMember(g.id, uid)
                    : null;
                if (cachedMem) {
                  addFoundGuild(g.id, cachedMem);
                } else {
                  toQuery.push(g.id);
                }
              }
              syncFoundToUI(total - toQuery.length, toQuery.length === 0);
              if (toQuery.length === 0) return;

              // Pass 2: Active Gateway member lookup in batches
              var onChunk = function (evt) {
                try {
                  if (!evt || !evt.guildId || !Array.isArray(evt.members)) return;
                  for (var mi = 0; mi < evt.members.length; mi++) {
                    var m = evt.members[mi];
                    var mid = m && m.user ? String(m.user.id) : m && m.userId ? String(m.userId) : "";
                    if (mid === String(uid)) {
                      addFoundGuild(String(evt.guildId), m);
                      syncFoundToUI(Math.min(total, idx), false);
                      break;
                    }
                  }
                } catch (_) {}
              };

              if (FluxDisp && typeof FluxDisp.subscribe === "function") {
                try {
                  FluxDisp.subscribe("GUILD_MEMBERS_CHUNK", onChunk);
                } catch (_) {}
              }

              var idx = 0;
              var batchSize = 6;
              var runBatch = function () {
                if (idx >= toQuery.length) {
                  // Wait 1.2s for trailing chunks, then do a final GuildMemberStore sweep
                  setTimeout(function () {
                    try {
                      if (FluxDisp && typeof FluxDisp.unsubscribe === "function") {
                        FluxDisp.unsubscribe("GUILD_MEMBERS_CHUNK", onChunk);
                      }
                      for (var fi = 0; fi < allGuilds.length; fi++) {
                        var fg = allGuilds[fi];
                        var fm =
                          GuildMemberStore && typeof GuildMemberStore.getMember === "function"
                            ? GuildMemberStore.getMember(fg.id, uid)
                            : null;
                        if (fm) addFoundGuild(fg.id, fm);
                      }
                    } catch (_) {}
                    syncFoundToUI(total, true);
                  }, 1200);
                  return;
                }

                var batch = toQuery.slice(idx, idx + batchSize);
                idx += batch.length;
                for (var bi = 0; bi < batch.length; bi++) {
                  var qGid = batch[bi];
                  try {
                    if (MemberRequester && typeof MemberRequester.requestMembersById === "function") {
                      MemberRequester.requestMembersById(qGid, [uid], false);
                    } else if (MemberRequester && typeof MemberRequester.requestGuildMembers === "function") {
                      MemberRequester.requestGuildMembers([qGid], { userIds: [uid], presences: false });
                    } else if (FluxDisp && typeof FluxDisp.dispatch === "function") {
                      FluxDisp.dispatch({
                        type: "GUILD_MEMBERS_REQUEST",
                        guildIds: [qGid],
                        userIds: [uid],
                        presences: false,
                      });
                    }
                  } catch (_) {}
                }
                syncFoundToUI(total - toQuery.length + idx, false);
                setTimeout(runBatch, 320);
              };

              runBatch();
            } catch (e) {
              warn("startLocalGuildScan error: " + e);
              setScan({ scanning: false, done: true, scanned: 0, total: 0, found: 0 });
            }
          };

          var listItems = activeTab === "friends" ? data.friends : data.guilds;

          return React.createElement(
            View,
            null,
            // Yellow Warning Banner when mutualGuilds empty + bio empty + not friend
            possiblyBlocked
              ? React.createElement(
                  Pressable,
                  {
                    onPress: function () {
                      loadMutuals("guilds");
                    },
                    style: function (ps) {
                      return {
                        backgroundColor: "rgba(240, 178, 50, 0.14)",
                        borderWidth: 1,
                        borderColor: "rgba(240, 178, 50, 0.7)",
                        borderRadius: 12,
                        paddingVertical: 10,
                        paddingHorizontal: 14,
                        marginHorizontal: 16,
                        marginVertical: 6,
                        opacity: ps && ps.pressed ? 0.75 : 1,
                      };
                    },
                  },
                  React.createElement(
                    Text,
                    {
                      style: {
                        color: "#F0B232",
                        fontSize: 14,
                        fontWeight: "700",
                      },
                    },
                    "⚠️ 對方可能封鎖了你"
                  )
                )
              : null,
            !hideDefaultButton
              ? React.createElement(
                  Pressable,
                  {
                    onPress: function () {
                      loadMutuals("friends");
                    },
                    style: function (ps) {
                      return {
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        backgroundColor: "rgba(255,255,255,0.06)",
                        borderRadius: 12,
                        paddingVertical: 12,
                        paddingHorizontal: 14,
                        marginHorizontal: 16,
                        marginVertical: 6,
                        opacity: ps && ps.pressed ? 0.7 : 1,
                      };
                    },
                  },
                  React.createElement(
                    Text,
                    { style: { color: "#DBDEE1", fontSize: 14, fontWeight: "600" } },
                    "共同好友 / 共同服務器"
                  ),
                  React.createElement(
                    Text,
                    { style: { color: "#949BA4", fontSize: 16, fontWeight: "600" } },
                    "›"
                  )
                )
              : React.createElement(
                  Pressable,
                  {
                    onPress: function () {
                      loadMutuals("guilds");
                    },
                    style: function (ps) {
                      return {
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        backgroundColor: "rgba(240, 178, 50, 0.10)",
                        borderWidth: 1,
                        borderColor: "rgba(240, 178, 50, 0.35)",
                        borderRadius: 12,
                        paddingVertical: 10,
                        paddingHorizontal: 14,
                        marginHorizontal: 16,
                        marginVertical: 4,
                        opacity: ps && ps.pressed ? 0.7 : 1,
                      };
                    },
                  },
                  React.createElement(
                    Text,
                    { style: { color: "#F0B232", fontSize: 13.5, fontWeight: "600" } },
                    scan.cachedAt
                      ? "🔍 本地共同服務器（已紀錄 " + scan.found + " 個）"
                      : "🔍 本地確認共同服務器"
                  ),
                  React.createElement(
                    Text,
                    { style: { color: "#F0B232", fontSize: 15, fontWeight: "600" } },
                    "›"
                  )
                ),
            Modal
              ? React.createElement(
                  Modal,
                  {
                    visible: visible,
                    transparent: true,
                    animationType: "slide",
                    onRequestClose: function () {
                      setVisible(false);
                    },
                  },
                  React.createElement(
                    View,
                    {
                      style: {
                        flex: 1,
                        backgroundColor: "rgba(0,0,0,0.6)",
                        justifyContent: "flex-end",
                      },
                    },
                    React.createElement(Pressable, {
                      style: { flex: 1 },
                      onPress: function () {
                        setVisible(false);
                      },
                    }),
                    React.createElement(
                      View,
                      {
                        style: {
                          backgroundColor: "#1E1F22",
                          borderTopLeftRadius: 20,
                          borderTopRightRadius: 20,
                          maxHeight: "75%",
                          minHeight: 320,
                          paddingTop: 14,
                          paddingBottom: 24,
                        },
                      },
                      // Header
                      React.createElement(
                        View,
                        {
                          style: {
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingHorizontal: 18,
                            paddingBottom: 12,
                          },
                        },
                        React.createElement(
                          Text,
                          { style: { color: "#FFFFFF", fontSize: 17, fontWeight: "700" } },
                          "共同好友與服務器"
                        ),
                        React.createElement(
                          Pressable,
                          {
                            onPress: function () {
                              setVisible(false);
                            },
                            hitSlop: 10,
                          },
                          React.createElement(
                            Text,
                            { style: { color: "#949BA4", fontSize: 18, fontWeight: "700" } },
                            "✕"
                          )
                        )
                      ),
                      // Tabs
                      React.createElement(
                        View,
                        {
                          style: {
                            flexDirection: "row",
                            paddingHorizontal: 16,
                            marginBottom: 10,
                          },
                        },
                        React.createElement(
                          Pressable,
                          {
                            onPress: function () {
                              setActiveTab("friends");
                            },
                            style: {
                              flex: 1,
                              paddingVertical: 8,
                              borderRadius: 10,
                              backgroundColor: activeTab === "friends" ? "#5865F2" : "#2B2D31",
                              alignItems: "center",
                              marginRight: 6,
                            },
                          },
                          React.createElement(
                            Text,
                            { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" } },
                            "共同好友 (" + data.friends.length + ")"
                          )
                        ),
                        React.createElement(
                          Pressable,
                          {
                            onPress: function () {
                              setActiveTab("guilds");
                            },
                            style: {
                              flex: 1,
                              paddingVertical: 8,
                              borderRadius: 10,
                              backgroundColor: activeTab === "guilds" ? "#5865F2" : "#2B2D31",
                              alignItems: "center",
                              marginLeft: 6,
                            },
                          },
                          React.createElement(
                            Text,
                            { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" } },
                            "共同服務器 (" + data.guilds.length + ")"
                          )
                        )
                      ),
                      // Local Guild Scan Button + Last Recorded Cache Timestamp inside Mutual Guilds Tab
                      activeTab === "guilds" && !data.loading
                        ? React.createElement(
                            View,
                            { style: { paddingHorizontal: 16, marginBottom: 10 } },
                            scan.cachedAt
                              ? React.createElement(
                                  Text,
                                  {
                                    style: {
                                      color: "#949BA4",
                                      fontSize: 11,
                                      marginBottom: 6,
                                      textAlign: "center",
                                    },
                                  },
                                  "上次掃描記錄：" +
                                    formatCacheTime(scan.cachedAt) +
                                    "（已找到 " +
                                    scan.found +
                                    " 個共同服務器）"
                                )
                              : null,
                            React.createElement(
                              Pressable,
                              {
                                onPress: startLocalGuildScan,
                                style: function (ps) {
                                  return {
                                    backgroundColor: scan.scanning ? "#4E5058" : "#F0B232",
                                    borderRadius: 10,
                                    paddingVertical: 10,
                                    paddingHorizontal: 12,
                                    alignItems: "center",
                                    opacity: ps && ps.pressed ? 0.75 : 1,
                                  };
                                },
                              },
                              React.createElement(
                                Text,
                                {
                                  style: {
                                    color: scan.scanning ? "#FFFFFF" : "#1E1F22",
                                    fontSize: 13,
                                    fontWeight: "700",
                                  },
                                },
                                scan.scanning
                                  ? "掃描各服務器成員中 (" + scan.scanned + " / " + scan.total + ")..."
                                  : scan.cachedAt
                                  ? "🔄 手動重新掃描共同服務器"
                                  : "🔍 本地確認共同服務器"
                              )
                            )
                          )
                        : null,
                      // Body
                      data.loading
                        ? React.createElement(
                            View,
                            { style: { paddingVertical: 48, alignItems: "center" } },
                            ActivityIndicator
                              ? React.createElement(ActivityIndicator, { size: "large", color: "#5865F2" })
                              : null,
                            React.createElement(
                              Text,
                              { style: { color: "#949BA4", fontSize: 13, marginTop: 10 } },
                              "載入中..."
                            )
                          )
                        : React.createElement(
                            ScrollView,
                            { style: { paddingHorizontal: 16 } },
                            listItems.length === 0
                              ? React.createElement(
                                  Text,
                                  {
                                    style: {
                                      color: "#949BA4",
                                      fontSize: 14,
                                      textAlign: "center",
                                      paddingVertical: 36,
                                    },
                                  },
                                  data.error
                                    ? "錯誤: " + data.error
                                    : activeTab === "friends"
                                    ? "沒有共同好友"
                                    : "沒有共同服務器"
                                )
                              : listItems.map(function (it, idx) {
                                  var imgUrl = activeTab === "friends" ? it.avatarUrl : it.iconUrl;
                                  var title = activeTab === "friends" ? it.displayName : it.name;
                                  var sub =
                                    activeTab === "friends"
                                      ? it.username
                                        ? "@" + it.username
                                        : it.id
                                      : it.nick
                                      ? "暱稱: " + it.nick
                                      : "";
                                  return React.createElement(
                                    Pressable,
                                    {
                                      key: it.id || String(idx),
                                      onPress: function () {
                                        setVisible(false);
                                        if (activeTab === "friends") {
                                          openUserProfileById(it.id);
                                        } else {
                                          navigateToGuildById(it.id);
                                        }
                                      },
                                      style: function (ps) {
                                        return {
                                          flexDirection: "row",
                                          alignItems: "center",
                                          paddingVertical: 10,
                                          borderBottomWidth: 1,
                                          borderBottomColor: "#2B2D31",
                                          opacity: ps && ps.pressed ? 0.65 : 1,
                                        };
                                      },
                                    },
                                    imgUrl && Image
                                      ? React.createElement(Image, {
                                          source: { uri: imgUrl },
                                          style: {
                                            width: 40,
                                            height: 40,
                                            borderRadius: activeTab === "friends" ? 20 : 12,
                                            backgroundColor: "#2B2D31",
                                            marginRight: 12,
                                          },
                                        })
                                      : React.createElement(
                                          View,
                                          {
                                            style: {
                                              width: 40,
                                              height: 40,
                                              borderRadius: activeTab === "friends" ? 20 : 12,
                                              backgroundColor: "#5865F2",
                                              alignItems: "center",
                                              justifyContent: "center",
                                              marginRight: 12,
                                            },
                                          },
                                          React.createElement(
                                            Text,
                                            { style: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 } },
                                            String(title || "?").slice(0, 1).toUpperCase()
                                          )
                                        ),
                                    React.createElement(
                                      View,
                                      { style: { flex: 1 } },
                                      React.createElement(
                                        Text,
                                        {
                                          numberOfLines: 1,
                                          style: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
                                        },
                                        title
                                      ),
                                      sub
                                        ? React.createElement(
                                            Text,
                                            {
                                              numberOfLines: 1,
                                              style: { color: "#949BA4", fontSize: 12, marginTop: 2 },
                                            },
                                            sub
                                          )
                                        : null
                                    )
                                  );
                                })
                          )
                    )
                  )
                )
              : null
          );
        }

        mutualsMod.exports[mutualsMod.key] = function (props) {
          var rendered = origMutualsComp.apply(this, arguments);
          try {
            var uid = extractUserIdFromArgs([props]);
            if (!uid || !isOtherHumanUser(uid)) {
              return rendered;
            }
            var pubBtn = CFG.publicMsgScan ? React.createElement(DcModPublicMessagesButton, { uid: uid }) : null;
            if (rendered === null || rendered === undefined || rendered === false) {
              return React.createElement(
                View,
                null,
                React.createElement(DcModMutualsEntry, {
                  uid: uid,
                  originallyHidden: true,
                  hideDefaultButton: false,
                }),
                pubBtn
              );
            }
            // Native mutuals card rendered: mount precision block check banner + direct Local Mutual Guilds button
            return React.createElement(
              View,
              null,
              rendered,
              CFG.forceMutuals || CFG.blockedWarn
                ? React.createElement(DcModMutualsEntry, {
                    uid: uid,
                    originallyHidden: false,
                    hideDefaultButton: true,
                  })
                : null,
              pubBtn
            );
          } catch (e) {
            warn("UserProfileMutuals patch error: " + e);
          }
          return rendered;
        };
        patched.mutualsComp = true;
        log(
          "Patched UserProfileMutuals (module " +
            mutualsMod.id +
            ", hasToken=" +
            !!(TokenMod && typeof TokenMod.getToken === "function") +
            ")"
        );
      }
    }

    // 5C. Hook UserProfileActionCreators.fetchProfile -> always request mutuals + call fetchMutualFriends
    if (!patched.profileFetch) {
      var profileActions =
        findByProps("fetchProfile", "fetchMutualFriends") || findByProps("fetchProfile");
      if (profileActions && typeof profileActions.fetchProfile === "function") {
        var origFetchProfile = profileActions.fetchProfile;
        var origFetchMutualFriends =
          typeof profileActions.fetchMutualFriends === "function"
            ? profileActions.fetchMutualFriends
            : null;

        profileActions.fetchProfile = function (userId, options) {
          try {
            if (userId && isOtherHumanUser(userId)) {
              var nextOpts = Object.assign({}, options || {}, {
                withMutualGuilds: true,
                withMutualFriends: true,
                withMutualFriendsCount: true,
              });
              arguments[1] = nextOpts;

              if (origFetchMutualFriends) {
                var now = Date.now();
                var prev = lastMutualFetchTs[userId] || 0;
                if (now - prev > 15000) {
                  lastMutualFetchTs[userId] = now;
                  setTimeout(function () {
                    try {
                      origFetchMutualFriends.call(profileActions, userId);
                    } catch (_) {}
                  }, 50);
                }
              }
            }
          } catch (e) {
            warn("fetchProfile patch error: " + e);
          }
          return origFetchProfile.apply(this, arguments);
        };
        patched.profileFetch = true;
        log("Patched UserProfileActionCreators.fetchProfile (hasFetchMutualFriends=" + !!origFetchMutualFriends + ")");
      }
    }
  }

  // =========================================================================
  // 6. Feature 5: Token Account Switcher (YouAccountActionSheet + App Sync)
  // =========================================================================
  var STORAGE_KEY_ACCOUNTS = "__dc_mod_v1_accounts";
  var accountState = {
    accounts: Array.isArray(INIT_STORE.accounts)
      ? INIT_STORE.accounts.filter(function (a) {
          return a && a.token;
        })
      : [],
    loaded: true,
    listeners: new Set(),
  };

  function notifyAccountsChanged() {
    accountState.listeners.forEach(function (fn) {
      try {
        fn();
      } catch (_) {}
    });
  }

  function getCurrentAccountInfo() {
    try {
      var UserStore = findByStoreName("UserStore") || findByProps("getCurrentUser", "getUser");
      var AuthStore = findByStoreName("AuthenticationStore") || findByProps("getToken");
      var me = UserStore && typeof UserStore.getCurrentUser === "function" ? UserStore.getCurrentUser() : null;
      var tok = AuthStore && typeof AuthStore.getToken === "function" ? AuthStore.getToken() : null;
      if (!me || !tok) return null;
      return {
        id: String(me.id || ""),
        username: String(me.username || ""),
        displayName: String(me.globalName || me.global_name || me.username || ""),
        avatar: String(me.avatar || ""),
        token: String(tok),
      };
    } catch (_) {
      return null;
    }
  }

  function saveAccountsLocal() {
    persistAllToNativeFile(false);
  }

  function loadAccountsLocal() {
    // Already hydrated synchronously from INIT_STORE!
  }

  function syncToModuleApp() {
    persistAllToNativeFile(true);
  }

  function upsertSavedAccount(acc) {
    if (!acc || !acc.token) return;
    var list = accountState.accounts.slice();
    var replaced = false;
    for (var i = 0; i < list.length; i++) {
      if ((acc.id && list[i].id === acc.id) || list[i].token === acc.token) {
        list[i] = acc;
        replaced = true;
        break;
      }
    }
    if (!replaced) list.push(acc);
    accountState.accounts = list;
    saveAccountsLocal();
    notifyAccountsChanged();
    syncToModuleApp();
  }

  function removeSavedAccount(idOrToken) {
    accountState.accounts = accountState.accounts.filter(function (a) {
      return a.id !== idOrToken && a.token !== idOrToken;
    });
    saveAccountsLocal();
    notifyAccountsChanged();
    syncToModuleApp();
  }

  function findOwnFnByProp(propName) {
    var found = null;
    iterateInitializedExports(function (exp) {
      var check = function (o) {
        if (!o || (typeof o !== "object" && typeof o !== "function")) return false;
        if (isWildcardProxy(o)) return false;
        if (Object.prototype.hasOwnProperty.call(o, propName) && typeof o[propName] === "function") {
          found = { obj: o, key: propName };
          return true;
        }
        return false;
      };
      if (check(exp)) return true;
      if (exp.default && check(exp.default)) return true;
      if (typeof exp === "object") {
        var ks = Object.keys(exp);
        if (ks.length <= 16) {
          for (var i = 0; i < ks.length; i++) {
            if (ks[i] !== "default" && check(exp[ks[i]])) return true;
          }
        }
      }
      return false;
    });
    return found;
  }

  function findTokenSwitchFn() {
    var sw = findOwnFnByProp("switchAccountToken");
    if (sw) return sw;
    var lg = findOwnFnByProp("loginToken");
    if (lg) return lg;
    return null;
  }

  function findTokenSwitchFnWithLazyScan() {
    var fn = findTokenSwitchFn();
    if (fn) return fn;
    // On-demand fast scan of uninitialized modules ONLY for switchAccountToken / loginToken
    var mods = getMetroModules();
    if (!mods || typeof globalThis.__r !== "function") return null;
    var checkExp = function (exp) {
      if (!exp || (typeof exp !== "object" && typeof exp !== "function")) return null;
      var tryObj = function (o) {
        if (!o || (typeof o !== "object" && typeof o !== "function")) return null;
        if (isWildcardProxy(o)) return null;
        if (Object.prototype.hasOwnProperty.call(o, "switchAccountToken") && typeof o.switchAccountToken === "function") {
          return { obj: o, key: "switchAccountToken" };
        }
        if (Object.prototype.hasOwnProperty.call(o, "loginToken") && typeof o.loginToken === "function") {
          return { obj: o, key: "loginToken" };
        }
        return null;
      };
      var r = tryObj(exp) || (exp.default ? tryObj(exp.default) : null);
      if (r) return r;
      if (typeof exp === "object") {
        var ks = Object.keys(exp);
        if (ks.length <= 16) {
          for (var i = 0; i < ks.length; i++) {
            if (ks[i] !== "default") {
              r = tryObj(exp[ks[i]]);
              if (r) return r;
            }
          }
        }
      }
      return null;
    };

    var result = null;
    var scanId = function (m, id) {
      if (result || !m || m.isInitialized) return;
      try {
        var exp = globalThis.__r(id);
        var hit = checkExp(exp);
        if (hit) {
          result = hit;
          globalThis.__DC_MOD_FOUND_IDS = Object.assign({}, INIT_STORE.foundIds || {}, { switchModId: id });
          persistAllToNativeFile(false);
          log("Lazy-discovered " + hit.key + " at module " + id);
        }
      } catch (_) {}
    };

    if (typeof mods.forEach === "function" && typeof mods.get === "function") {
      mods.forEach(scanId);
    } else {
      var ks = Object.keys(mods);
      for (var i = 0; i < ks.length && !result; i++) {
        scanId(mods[ks[i]], ks[i]);
      }
    }
    return result;
  }

  function switchToToken(rawToken) {
    var token = String(rawToken || "").trim().replace(/^["']|["']$/g, "");
    if (!token) return false;
    var switcher = findTokenSwitchFnWithLazyScan();
    if (!switcher) {
      var tm = findOwnFnByProp("setToken");
      var rn = findByProps("NativeModules", "View");
      var bu = rn && rn.NativeModules && rn.NativeModules.BundleUpdaterManager;
      if (tm && tm.obj && typeof tm.obj.setToken === "function") {
        log("Switching account via TokenManager.setToken + reload...");
        try {
          tm.obj.setToken(token);
          if (bu && typeof bu.reload === "function") {
            setTimeout(function () {
              bu.reload();
            }, 150);
          }
          return true;
        } catch (e) {
          warn("TokenManager.setToken fallback error: " + e);
        }
      }
      warn("Could not find switchAccountToken / loginToken / TokenManager!");
      return false;
    }
    log("Switching account via " + switcher.key + "...");
    try {
      var ActionSheet = findByProps("hideActionSheet");
      if (ActionSheet && typeof ActionSheet.hideActionSheet === "function") {
        try {
          ActionSheet.hideActionSheet();
        } catch (_) {}
      }
      switcher.obj[switcher.key](token);
      setTimeout(function () {
        notifyStateChanged();
        syncToModuleApp();
      }, 2500);
      setTimeout(function () {
        notifyStateChanged();
        syncToModuleApp();
      }, 5500);
      return true;
    } catch (e) {
      warn("switchToToken error: " + e);
      return false;
    }
  }

  function fetchAccountInfoByToken(rawToken) {
    var token = String(rawToken || "").trim().replace(/^["']|["']$/g, "");
    if (!token) return Promise.reject(new Error("Token 不能為空"));
    return fetch("https://discord.com/api/v9/users/@me", {
      method: "GET",
      headers: {
        Authorization: token,
        "Content-Type": "application/json",
      },
    }).then(function (res) {
      if (!res.ok) {
        throw new Error("Token 驗證失敗 (HTTP " + res.status + ")");
      }
      return res.json().then(function (u) {
        return {
          id: String(u.id || ""),
          username: String(u.username || ""),
          displayName: String(u.global_name || u.username || ""),
          avatar: String(u.avatar || ""),
          token: token,
        };
      });
    });
  }

  // Receive commands from MainActivity (SWITCH_TOKEN / SYNC_ACCOUNTS)
  globalThis.__DC_MOD_ON_NATIVE_CMD = function (jsonStr) {
    try {
      var data = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
      if (!data) return;
      if (data.accountsJson) {
        try {
          var arr = JSON.parse(data.accountsJson);
          if (Array.isArray(arr)) {
            accountState.accounts = arr.filter(function (a) {
              return a && a.token;
            });
            // Do NOT call saveAccountsLocal() here (MainHook already persisted to disk);
            // calling persistAllToNativeFile() would bounce SYNC_FROM_DISCORD back!
            notifyAccountsChanged();
          }
        } catch (_) {}
      }
      if (data.translateConfigJson) {
        try {
          var tc = JSON.parse(data.translateConfigJson);
          if (tc && typeof tc === "object") {
            if (typeof tc.translateEnabled === "boolean") CFG.translateEnabled = tc.translateEnabled;
            if (typeof tc.translateMode === "string" && tc.translateMode) CFG.translateMode = tc.translateMode;
            if (typeof tc.translateTargetLang === "string" && tc.translateTargetLang) {
              CFG.translateTargetLang = tc.translateTargetLang;
            }
            if (typeof tc.translateProvider === "string" && tc.translateProvider) {
              CFG.translateProvider = tc.translateProvider;
            }
            nativeLog(
              "Live-updated translate config: enabled=" +
                CFG.translateEnabled +
                " mode=" +
                CFG.translateMode +
                " lang=" +
                CFG.translateTargetLang +
                " provider=" +
                CFG.translateProvider
            );
          }
        } catch (_) {}
      }
      if (data.cmd === "SWITCH_TOKEN" && data.token) {
        switchToToken(data.token);
      }
    } catch (e) {
      warn("__DC_MOD_ON_NATIVE_CMD error: " + e);
    }
  };

  function setupAccountSwitcherHook() {
    if (!CFG.accountSwitcher || patched.accountSwitcher) return;

    var React = findByProps("createElement", "useState", "useEffect");
    var RN = findByProps("View", "Text", "StyleSheet");
    if (!React || !RN) return;

    var View = RN.View;
    var Text = RN.Text;
    var Pressable = RN.Pressable || RN.TouchableOpacity;
    var Modal = RN.Modal;
    var ScrollView = RN.ScrollView;
    var TextInput = RN.TextInput;

    function DcModAccountSwitcherButton() {
      var tickState = React.useState(0);
      var setTick = tickState[1];
      React.useEffect(function () {
        var onChange = function () {
          setTick(function (v) {
            return v + 1;
          });
        };
        accountState.listeners.add(onChange);
        return function () {
          accountState.listeners.delete(onChange);
        };
      }, []);

      var modalState = React.useState(false);
      var modalVisible = modalState[0];
      var setModalVisible = modalState[1];

      var addModeState = React.useState(0); // 0=closed, 1=token, 2=credentials
      var addMode = addModeState[0];
      var setAddMode = addModeState[1];

      var tokenInputState = React.useState("");
      var tokenInput = tokenInputState[0];
      var setTokenInput = tokenInputState[1];

      var loginInputState = React.useState("");
      var loginInput = loginInputState[0];
      var setLoginInput = loginInputState[1];

      var passInputState = React.useState("");
      var passInput = passInputState[0];
      var setPassInput = passInputState[1];

      var mfaState = React.useState({ ticket: "", code: "", andSwitch: false });
      var mfa = mfaState[0];
      var setMfa = mfaState[1];

      var statusMsgState = React.useState("");
      var statusMsg = statusMsgState[0];
      var setStatusMsg = statusMsgState[1];

      var cur = getCurrentAccountInfo();
      var savedList = accountState.accounts;

      var handleAddToken = function (andSwitch) {
        if (!tokenInput || !tokenInput.trim()) {
          setStatusMsg("請輸入 Token");
          return;
        }
        setStatusMsg("驗證並提取帳號資訊中...");
        fetchAccountInfoByToken(tokenInput)
          .then(function (acc) {
            upsertSavedAccount(acc);
            setTokenInput("");
            setAddMode(0);
            setStatusMsg("已儲存：" + (acc.displayName || acc.username));
            if (andSwitch) {
              setModalVisible(false);
              switchToToken(acc.token);
            }
          })
          .catch(function (err) {
            setStatusMsg(String(err && err.message ? err.message : err));
          });
      };

      var handleCredLogin = function (andSwitch) {
        if (!loginInput.trim() || !passInput) {
          setStatusMsg("請輸入電子郵件／手機號碼與密碼");
          return;
        }
        setStatusMsg("正在登入並提取 Token...");
        fetch("https://discord.com/api/v9/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            login: loginInput.trim(),
            password: passInput,
            undelete: false,
          }),
        })
          .then(function (res) {
            return res.json().then(function (body) {
              return { status: res.status, body: body };
            });
          })
          .then(function (r) {
            var b = r.body || {};
            if (b.captcha_key) {
              setStatusMsg("Discord 要求人機驗證，請改用 Token 匯入");
              return;
            }
            if (b.mfa && b.ticket) {
              setMfa({ ticket: String(b.ticket), code: "", andSwitch: !!andSwitch });
              setStatusMsg("請輸入 6 位數兩步驟驗證碼 (2FA)");
              return;
            }
            if (b.token) {
              return fetchAccountInfoByToken(b.token).then(function (acc) {
                upsertSavedAccount(acc);
                setLoginInput("");
                setPassInput("");
                setMfa({ ticket: "", code: "", andSwitch: false });
                setAddMode(0);
                setStatusMsg("已提取並儲存：" + (acc.displayName || acc.username));
                if (andSwitch) {
                  setModalVisible(false);
                  switchToToken(acc.token);
                }
              });
            }
            setStatusMsg(b.message || "登入失敗 (HTTP " + r.status + ")");
          })
          .catch(function (err) {
            setStatusMsg("登入錯誤：" + String(err && err.message ? err.message : err));
          });
      };

      var handleMfaSubmit = function () {
        if (!mfa.ticket || !mfa.code.trim()) {
          setStatusMsg("請輸入驗證碼");
          return;
        }
        setStatusMsg("正在驗證 2FA...");
        fetch("https://discord.com/api/v9/auth/mfa/totp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: mfa.code.trim(), ticket: mfa.ticket }),
        })
          .then(function (res) {
            return res.json().then(function (body) {
              return { status: res.status, body: body };
            });
          })
          .then(function (r) {
            var b = r.body || {};
            if (b.token) {
              var shouldSwitch = mfa.andSwitch;
              return fetchAccountInfoByToken(b.token).then(function (acc) {
                upsertSavedAccount(acc);
                setLoginInput("");
                setPassInput("");
                setMfa({ ticket: "", code: "", andSwitch: false });
                setAddMode(0);
                setStatusMsg("已提取並儲存：" + (acc.displayName || acc.username));
                if (shouldSwitch) {
                  setModalVisible(false);
                  switchToToken(acc.token);
                }
              });
            }
            setStatusMsg(b.message || "2FA 驗證失敗 (HTTP " + r.status + ")");
          })
          .catch(function (err) {
            setStatusMsg("2FA 錯誤：" + String(err && err.message ? err.message : err));
          });
      };

      return React.createElement(
        View,
        { style: { marginLeft: 6, justifyContent: "center", alignItems: "center" } },
        React.createElement(
          Pressable,
          {
            onPress: function () {
              syncToModuleApp();
              setStatusMsg("");
              setModalVisible(true);
            },
            hitSlop: 6,
            accessibilityRole: "button",
            accessibilityLabel: "切換帳號",
            style: function (ps) {
              return {
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: "rgba(88, 101, 242, 0.22)",
                borderWidth: 1,
                borderColor: "rgba(88, 101, 242, 0.6)",
                alignItems: "center",
                justifyContent: "center",
                opacity: ps && ps.pressed ? 0.65 : 1,
              };
            },
          },
          React.createElement(
            Text,
            {
              style: {
                color: "#FFFFFF",
                fontSize: 16,
                fontWeight: "700",
                includeFontPadding: false,
              },
            },
            "⇄"
          )
        ),
        Modal
          ? React.createElement(
              Modal,
              {
                visible: modalVisible,
                transparent: true,
                animationType: "slide",
                onRequestClose: function () {
                  setModalVisible(false);
                },
              },
              React.createElement(
                View,
                {
                  style: {
                    flex: 1,
                    backgroundColor: "rgba(0,0,0,0.65)",
                    justifyContent: "flex-end",
                  },
                },
                React.createElement(Pressable, {
                  style: { flex: 1 },
                  onPress: function () {
                    setModalVisible(false);
                  },
                }),
                React.createElement(
                  View,
                  {
                    style: {
                      backgroundColor: "#1E1F22",
                      borderTopLeftRadius: 20,
                      borderTopRightRadius: 20,
                      maxHeight: "82%",
                      paddingTop: 16,
                      paddingBottom: 26,
                      paddingHorizontal: 16,
                    },
                  },
                  // Header
                  React.createElement(
                    View,
                    {
                      style: {
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 12,
                      },
                    },
                    React.createElement(
                      Text,
                      { style: { color: "#FFFFFF", fontSize: 18, fontWeight: "700" } },
                      "Token 快捷切換帳號"
                    ),
                    React.createElement(
                      Pressable,
                      {
                        onPress: function () {
                          setModalVisible(false);
                        },
                        hitSlop: 10,
                      },
                      React.createElement(
                        Text,
                        { style: { color: "#949BA4", fontSize: 18, fontWeight: "700" } },
                        "✕"
                      )
                    )
                  ),
                  // Current Account & Action Buttons
                  React.createElement(
                    View,
                    {
                      style: {
                        backgroundColor: "#2B2D31",
                        borderRadius: 12,
                        padding: 12,
                        marginBottom: 12,
                      },
                    },
                    React.createElement(
                      Text,
                      { style: { color: "#B5BAC1", fontSize: 12 } },
                      cur
                        ? "當前帳號：" + (cur.displayName || cur.username) + " (@" + cur.username + ")"
                        : "當前帳號：載入中"
                    ),
                    React.createElement(
                      View,
                      { style: { flexDirection: "row", marginTop: 10 } },
                      React.createElement(
                        Pressable,
                        {
                          onPress: function () {
                            if (cur) {
                              upsertSavedAccount(cur);
                              setStatusMsg("已儲存當前帳號 Token！");
                            }
                          },
                          style: {
                            flex: 1,
                            backgroundColor: "#5865F2",
                            borderRadius: 9,
                            paddingVertical: 9,
                            alignItems: "center",
                            marginRight: 6,
                          },
                        },
                        React.createElement(
                          Text,
                          { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" } },
                          "儲存當前 Token"
                        )
                      ),
                      React.createElement(
                        Pressable,
                        {
                          onPress: function () {
                            setAddMode(addMode === 1 ? 0 : 1);
                            setMfa({ ticket: "", code: "", andSwitch: false });
                            setStatusMsg("");
                          },
                          style: {
                            flex: 1,
                            backgroundColor: "#4E5058",
                            borderRadius: 9,
                            paddingVertical: 9,
                            alignItems: "center",
                            marginHorizontal: 4,
                          },
                        },
                        React.createElement(
                          Text,
                          { style: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" } },
                          addMode === 1 ? "取消" : "輸入 Token"
                        )
                      ),
                      React.createElement(
                        Pressable,
                        {
                          onPress: function () {
                            setAddMode(addMode === 2 ? 0 : 2);
                            setMfa({ ticket: "", code: "", andSwitch: false });
                            setStatusMsg("");
                          },
                          style: {
                            flex: 1,
                            backgroundColor: "#248046",
                            borderRadius: 9,
                            paddingVertical: 9,
                            alignItems: "center",
                            marginLeft: 4,
                          },
                        },
                        React.createElement(
                          Text,
                          { style: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" } },
                          addMode === 2 ? "取消" : "帳密登入提取"
                        )
                      )
                    )
                  ),
                  // Status Message
                  statusMsg
                    ? React.createElement(
                        Text,
                        {
                          style: {
                            color: "#FAA61A",
                            fontSize: 12,
                            marginBottom: 8,
                            textAlign: "center",
                          },
                        },
                        statusMsg
                      )
                    : null,
                  // Add Token Box (mode 1)
                  addMode === 1 && TextInput
                    ? React.createElement(
                        View,
                        {
                          style: {
                            backgroundColor: "#2B2D31",
                            borderRadius: 12,
                            padding: 12,
                            marginBottom: 12,
                          },
                        },
                        React.createElement(TextInput, {
                          value: tokenInput,
                          onChangeText: setTokenInput,
                          placeholder: "貼上 Discord Token...",
                          placeholderTextColor: "#80848E",
                          autoCapitalize: "none",
                          autoCorrect: false,
                          style: {
                            backgroundColor: "#1E1F22",
                            color: "#FFFFFF",
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            fontSize: 13,
                            marginBottom: 10,
                          },
                        }),
                        React.createElement(
                          View,
                          { style: { flexDirection: "row" } },
                          React.createElement(
                            Pressable,
                            {
                              onPress: function () {
                                handleAddToken(false);
                              },
                              style: {
                                flex: 1,
                                backgroundColor: "#4E5058",
                                borderRadius: 8,
                                paddingVertical: 8,
                                alignItems: "center",
                                marginRight: 6,
                              },
                            },
                            React.createElement(
                              Text,
                              { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" } },
                              "提取並儲存"
                            )
                          ),
                          React.createElement(
                            Pressable,
                            {
                              onPress: function () {
                                handleAddToken(true);
                              },
                              style: {
                                flex: 1,
                                backgroundColor: "#5865F2",
                                borderRadius: 8,
                                paddingVertical: 8,
                                alignItems: "center",
                                marginLeft: 6,
                              },
                            },
                            React.createElement(
                              Text,
                              { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" } },
                              "提取並立即切換"
                            )
                          )
                        )
                      )
                    : null,
                  // Regular Credential Login Box (mode 2, does NOT log out current account!)
                  addMode === 2 && TextInput
                    ? React.createElement(
                        View,
                        {
                          style: {
                            backgroundColor: "#2B2D31",
                            borderRadius: 12,
                            padding: 12,
                            marginBottom: 12,
                          },
                        },
                        mfa.ticket
                          ? React.createElement(
                              View,
                              null,
                              React.createElement(TextInput, {
                                value: mfa.code,
                                onChangeText: function (t) {
                                  setMfa(Object.assign({}, mfa, { code: t }));
                                },
                                placeholder: "輸入 6 位數兩步驟驗證碼 (2FA)...",
                                placeholderTextColor: "#80848E",
                                autoCapitalize: "none",
                                autoCorrect: false,
                                style: {
                                  backgroundColor: "#1E1F22",
                                  color: "#FFFFFF",
                                  borderRadius: 8,
                                  paddingHorizontal: 10,
                                  paddingVertical: 8,
                                  fontSize: 13,
                                  marginBottom: 10,
                                },
                              }),
                              React.createElement(
                                Pressable,
                                {
                                  onPress: handleMfaSubmit,
                                  style: {
                                    backgroundColor: "#5865F2",
                                    borderRadius: 8,
                                    paddingVertical: 9,
                                    alignItems: "center",
                                  },
                                },
                                React.createElement(
                                  Text,
                                  { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" } },
                                  "驗證 2FA 並提取 Token"
                                )
                              )
                            )
                          : React.createElement(
                              View,
                              null,
                              React.createElement(TextInput, {
                                value: loginInput,
                                onChangeText: setLoginInput,
                                placeholder: "電子郵件或手機號碼",
                                placeholderTextColor: "#80848E",
                                autoCapitalize: "none",
                                autoCorrect: false,
                                style: {
                                  backgroundColor: "#1E1F22",
                                  color: "#FFFFFF",
                                  borderRadius: 8,
                                  paddingHorizontal: 10,
                                  paddingVertical: 8,
                                  fontSize: 13,
                                  marginBottom: 8,
                                },
                              }),
                              React.createElement(TextInput, {
                                value: passInput,
                                onChangeText: setPassInput,
                                placeholder: "密碼",
                                placeholderTextColor: "#80848E",
                                secureTextEntry: true,
                                autoCapitalize: "none",
                                autoCorrect: false,
                                style: {
                                  backgroundColor: "#1E1F22",
                                  color: "#FFFFFF",
                                  borderRadius: 8,
                                  paddingHorizontal: 10,
                                  paddingVertical: 8,
                                  fontSize: 13,
                                  marginBottom: 10,
                                },
                              }),
                              React.createElement(
                                View,
                                { style: { flexDirection: "row" } },
                                React.createElement(
                                  Pressable,
                                  {
                                    onPress: function () {
                                      handleCredLogin(false);
                                    },
                                    style: {
                                      flex: 1,
                                      backgroundColor: "#4E5058",
                                      borderRadius: 8,
                                      paddingVertical: 8,
                                      alignItems: "center",
                                      marginRight: 6,
                                    },
                                  },
                                  React.createElement(
                                    Text,
                                    { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" } },
                                    "登入並儲存"
                                  )
                                ),
                                React.createElement(
                                  Pressable,
                                  {
                                    onPress: function () {
                                      handleCredLogin(true);
                                    },
                                    style: {
                                      flex: 1,
                                      backgroundColor: "#5865F2",
                                      borderRadius: 8,
                                      paddingVertical: 8,
                                      alignItems: "center",
                                      marginLeft: 6,
                                    },
                                  },
                                  React.createElement(
                                    Text,
                                    { style: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" } },
                                    "登入並切換"
                                  )
                                )
                              )
                            )
                      )
                    : null,
                  // Saved Accounts List
                  React.createElement(
                    ScrollView,
                    { style: { maxHeight: 280 } },
                    savedList.length === 0
                      ? React.createElement(
                          Text,
                          {
                            style: {
                              color: "#949BA4",
                              fontSize: 13,
                              textAlign: "center",
                              paddingVertical: 20,
                            },
                          },
                          "尚無已儲存帳號"
                        )
                      : savedList.map(function (acc, idx) {
                          var isCur =
                            cur && ((acc.id && acc.id === cur.id) || acc.token === cur.token);
                          return React.createElement(
                            View,
                            {
                              key: acc.id || String(idx),
                              style: {
                                flexDirection: "row",
                                alignItems: "center",
                                backgroundColor: isCur ? "#383A40" : "#2B2D31",
                                borderRadius: 10,
                                paddingVertical: 10,
                                paddingHorizontal: 12,
                                marginBottom: 8,
                                borderWidth: isCur ? 1 : 0,
                                borderColor: "#5865F2",
                              },
                            },
                            React.createElement(
                              View,
                              { style: { flex: 1, marginRight: 8 } },
                              React.createElement(
                                Text,
                                {
                                  numberOfLines: 1,
                                  style: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
                                },
                                (isCur ? "● " : "") + (acc.displayName || acc.username || acc.id)
                              ),
                              React.createElement(
                                Text,
                                {
                                  numberOfLines: 1,
                                  style: { color: "#949BA4", fontSize: 11, marginTop: 2 },
                                },
                                (acc.username ? "@" + acc.username : acc.id) +
                                  (isCur ? " · 目前使用中" : "")
                              )
                            ),
                            !isCur
                              ? React.createElement(
                                  Pressable,
                                  {
                                    onPress: function () {
                                      setModalVisible(false);
                                      switchToToken(acc.token);
                                    },
                                    style: {
                                      backgroundColor: "#5865F2",
                                      borderRadius: 8,
                                      paddingVertical: 6,
                                      paddingHorizontal: 12,
                                      marginRight: 6,
                                    },
                                  },
                                  React.createElement(
                                    Text,
                                    { style: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" } },
                                    "切換"
                                  )
                                )
                              : null,
                            React.createElement(
                              Pressable,
                              {
                                onPress: function () {
                                  removeSavedAccount(acc.id || acc.token);
                                },
                                style: {
                                  backgroundColor: "#DA373C",
                                  borderRadius: 8,
                                  paddingVertical: 6,
                                  paddingHorizontal: 10,
                                },
                              },
                              React.createElement(
                                Text,
                                { style: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" } },
                                "刪除"
                              )
                            )
                          );
                        })
                  )
                )
              )
            )
          : null
      );
    }

    // Hook YouBarNotificationsButton (supports plain fn, React.memo, and forwardRef!)
    var notifBtnMod =
      findComponentByName("YouBarNotificationsButton") ||
      findComponentByName("NotificationsButton") ||
      findComponentByName("YouBar");
    if (notifBtnMod) {
      var origNotifBtn = notifBtnMod.target[notifBtnMod.key];
      notifBtnMod.target[notifBtnMod.key] = function () {
        var res = origNotifBtn.apply(this, arguments);
        try {
          return React.createElement(
            View,
            { style: { flexDirection: "row", alignItems: "center" } },
            res,
            React.createElement(DcModAccountSwitcherButton, null)
          );
        } catch (e) {
          warn("YouBarNotificationsButton patch error: " + e);
        }
        return res;
      };
      patched.accountSwitcher = true;
      var switcher = findTokenSwitchFn();
      log(
        "Patched YouBarNotificationsButton (module " +
          notifBtnMod.id +
          ", kind=" +
          notifBtnMod.kind +
          ", switchFn=" +
          (switcher ? switcher.key : "none") +
          ")"
      );
    } else {
      log("YouBarNotificationsButton not found yet on attempt #" + attempts);
    }
  }

  // =========================================================================
  // 7. Bootstrap & Retry Loop
  // =========================================================================
  var attempts = 0;
  var preloadedTargets = false;
  function preloadLazyDiscord35924Targets() {
    if (preloadedTargets || typeof globalThis.__r !== "function") return;
    preloadedTargets = true;
    // Verified real Discord 359.24 lazy module IDs (no proxy stubs!)
    var ids = [5813, 8416, 11897, 15980, 18628, 18670, 18676, 18783];
    if (INIT_STORE.foundIds && INIT_STORE.foundIds.switchModId) {
      ids.push(INIT_STORE.foundIds.switchModId);
    }
    for (var i = 0; i < ids.length; i++) {
      try {
        globalThis.__r(ids[i]);
      } catch (_) {}
    }
  }

  function tryPatchAll() {
    attempts++;
    try {
      preloadLazyDiscord35924Targets();
      if (attempts === 1 || attempts === 3 || attempts === 6) {
        var m = getMetroModules();
        var mCount = -1;
        var initCount = 0;
        if (m) {
          if (typeof m.size === "number" && typeof m.forEach === "function") {
            mCount = m.size;
            m.forEach(function (mod) {
              if (mod && mod.isInitialized) initCount++;
            });
          } else {
            var ks = Object.keys(m);
            mCount = ks.length;
            for (var i = 0; i < ks.length; i++) {
              if (m[ks[i]] && m[ks[i]].isInitialized) initCount++;
            }
          }
        }
        log(
          "Attempt #" +
            attempts +
            ": totalMods=" +
            mCount +
            ", initMods=" +
            initCount +
            ", patched=" +
            JSON.stringify(patched)
        );
      }
      loadPersistedState();
      loadAccountsLocal();
      loadLocalGuildsCache();
      setupAntiRecall();
      setupMessageActionSheetHook();
      setupGuildLongPressMenu();
      setupGuildsBarHook();
      setupForceMutuals();
      setupAccountSwitcherHook();
    } catch (e) {
      warn("tryPatchAll error: " + e);
    }

    var allDone =
      (!CFG.antiRecall || (patched.fluxDispatcher && patched.rowManager)) &&
      (!CFG.translateEnabled || (patched.rowManager && patched.actionSheet)) &&
      (!CFG.pinCollapse || (patched.guildMenu && patched.guildsBar && patched.sortedGuildStore)) &&
      (!CFG.forceMutuals || (patched.forceMutuals && patched.mutualsComp)) &&
      patched.accountSwitcher;

    if (allDone) {
      log("All hooks active after attempt #" + attempts + "!");
      setTimeout(syncToModuleApp, 2000);
      setTimeout(syncToModuleApp, 5000);
      return;
    }

    if (attempts <= 20) {
      setTimeout(tryPatchAll, attempts < 5 ? 400 : 1500);
    } else {
      log(
        "Stopped retrying. Status: " + JSON.stringify(patched)
      );
    }
  }

  // Run shortly after bundle execution so core modules are initialized
  setTimeout(tryPatchAll, 100);
  // Always sync current account to Module App regardless of retry state
  setTimeout(syncToModuleApp, 2000);
  setTimeout(syncToModuleApp, 5000);
})();
