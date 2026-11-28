'use strict';

async function report(status, text) {
  await chrome.storage.local.set({updateStatus: {status, text, time: Date.now()}});
  const badge = {checking: '…', error: '!', done: 'OK'};
  await chrome.action.setBadgeText({text: badge[status]});
  await chrome.action.setBadgeBackgroundColor({color: status === 'error' ? '#b92929' : '#28674d'});
}

function requestUpdate() {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connectNative('com.wxw.qc.updater');
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      reject(new Error(error?.message || 'Disconnected'));
    });
    port.onMessage.addListener(result => {
      resolve(result);
      port.disconnect();
    });
    port.postMessage({action: 'update'});
  });
}

async function checkForUpdate() {
  const current = chrome.runtime.getManifest().version;
  await report('checking', '正在检查并下载更新，请稍候。');
  let result;
  try {
    result = await requestUpdate();
  } catch {
    await report('error', '未能连接本机更新程序。请重试，仍然失败可运行完整安装包。');
    return;
  }
  if (!result?.ok || !/^\d+\.\d+\.\d+(\.\d+)?$/.test(result.version)) {
    await report('error', '更新未完成。请确认能访问 GitHub，再点「检查并应用更新」重试。');
    return;
  }
  if (result.version === current) {
    await report('done', (result.skipped ? '回退版本已加载 ' : '本次检查已是最新版 ') + current + '。');
    return;
  }
  await report('checking', '新版 ' + result.version + ' 已下载，正在重新加载助手。');
  await chrome.storage.local.set({appliedVersion: result.version});
  chrome.runtime.reload();
}

let inProgress;
function updateOnce() {
  if (!inProgress) {
    inProgress = checkForUpdate().finally(() => { inProgress = undefined; });
  }
  return inProgress;
}

chrome.runtime.onInstalled.addListener(async () => {
  const current = chrome.runtime.getManifest().version;
  const {appliedVersion} = await chrome.storage.local.get('appliedVersion');
  if (appliedVersion) await chrome.storage.local.remove('appliedVersion');
  if (appliedVersion === current) {
    await report('done', '已更新至 ' + current + '，请刷新旺销王扫码页。');
    return;
  }
  await updateOnce();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.action !== 'check-update' || sender.url !== chrome.runtime.getURL('popup.html')) return;
  updateOnce().then(() => reply({ok: true}), () => reply({ok: false}));
  return true;
});
