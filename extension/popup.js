'use strict';

const button = document.getElementById('apply');
const statusLine = document.getElementById('status');
document.getElementById('version').textContent = '当前运行版本：' + chrome.runtime.getManifest().version;

function show(status) {
  if (!status) {
    statusLine.textContent = '可以开始检查更新。';
    return;
  }
  const time = status.time ? new Date(status.time).toLocaleString('zh-CN') + '　' : '上次记录　';
  statusLine.textContent = time + status.text;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.updateStatus) show(changes.updateStatus.newValue);
});
chrome.storage.local.get('updateStatus').then(state => show(state.updateStatus));

button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({action: 'check-update'});
    if (!response?.ok) throw new Error();
  } catch {
    statusLine.textContent = '请重新打开助手确认当前运行版本。';
  } finally {
    button.disabled = false;
  }
});
