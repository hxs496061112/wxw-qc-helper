// Read only the current SKU image component's declared source. Element UI keeps
// this prop even when its inner image has been replaced by the error slot.
document.addEventListener('wxw-qc-read-photo', event => {
  const widget = event.target;
  if (!/^\/order\/startjob\/?$/.test(location.pathname) ||
      !(widget instanceof Element) ||
      !widget.matches('.center-body > .body-right > .right-center .select-center .select-image .el-image')) return;
  const source = widget.__vue__?.$props?.src;
  if (typeof source === 'string' && source.trim()) {
    widget.setAttribute('data-wxw-qc-photo', source);
  }
});
