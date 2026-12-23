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

const updateErrors = new Map([
  ['launch', '本机更新程序启动或运行异常，请用完整安装包修复。'],
  ['timeout', '本次检查超时，请稍后再试。'],
  ['init', '助手安装目录异常，请用完整安装包检查。'],
  ['lock', '更新程序正忙或目录不可写，请稍等再试。'],
  ['recover', '上一次更新尚未恢复，请保留安装目录。'],
  ['feed', '无法下载 GitHub 版本清单。'],
  ['manifest', '下载的版本清单格式异常。'],
  ['signature', '无法下载对应版本的签名。'],
  ['verify', '版本清单或签名校验未通过。'],
  ['local', '读取本机版本或核对文件失败。'],
  ['stale', '线上返回了更旧的版本，已停止降级。'],
  ['archive', '无法下载新版安装文件。'],
  ['integrity', '新版安装文件校验或解压失败。'],
  ['apply', '备份或替换文件失败，请检查文件占用和目录权限。']
]);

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
    const detail = updateErrors.get(result?.code) || '请运行完整安装包里的「检查更新原因」。';
    await report('error', '更新未完成。' + detail);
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
