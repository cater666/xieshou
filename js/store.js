"use strict";
/* 携首 · 本地存储：IndexedDB 优先，localStorage 兜底。所有数据只存本机浏览器。 */
XS.store = (function () {
  const DB = "xieshou-db", STORE = "kv", KEY = "state-v1";
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("no indexedDB"));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  async function idbGet() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      tx.onsuccess = () => resolve(tx.result || null);
      tx.onerror = () => reject(tx.error);
    });
  }
  async function idbSet(value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite").objectStore(STORE).put(value, KEY);
      tx.onsuccess = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  return {
    async load() {
      try { const v = await idbGet(); if (v) return v; } catch (e) { /* fallthrough */ }
      try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; }
      catch (e) { return null; }
    },
    async save(state) {
      try { await idbSet(state); return "IndexedDB"; }
      catch (e) {
        try { localStorage.setItem(KEY, JSON.stringify(state)); return "localStorage"; }
        catch (e2) { throw new Error("本地存储空间不足，请导出备份后清理字体/图纸"); }
      }
    }
  };
})();
