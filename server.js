// Replace inside <script> in server.js (sendFile function)
function sendFile(direction) {
  const isPc = direction === 'p2m';
  const input = document.getElementById(isPc ? 'pcFileInput' : 'fileInput');
  const btn = document.getElementById(isPc ? 'pcUploadBtn' : 'uploadBtn');
  const statusEl = document.getElementById(isPc ? 'pcUploadStatus' : 'uploadStatus');
  const progWrap = document.getElementById(isPc ? 'p2mProgWrap' : 'm2pProgWrap');
  const progBar = document.getElementById(isPc ? 'p2mProgBar' : 'm2pProgBar');

  if (!input.files || input.files.length === 0) {
    alert('Please select at least one file.');
    return;
  }

  const files = Array.from(input.files);
  const totalBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
  const totalMB = (totalBytes / (1024 * 1024)).toFixed(1);

  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  formData.append('room', room);
  formData.append('direction', direction);

  btn.disabled = true;
  progWrap.style.display = 'block';
  progBar.style.width = '0%';
  statusEl.innerText = 'Preparing ' + files.length + ' file(s) (' + totalMB + ' MB)...';

  const startedAt = Date.now();
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/upload', true);
  xhr.timeout = 300000;

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round((e.loaded / e.total) * 100);
      const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.2);
      const mbps = ((e.loaded / (1024 * 1024)) / elapsed).toFixed(2);
      progBar.style.width = pct + '%';
      statusEl.innerText = 'Uploading ' + pct + '% (' + mbps + ' MB/s)';
    }
  };

  xhr.onload = () => {
    btn.disabled = false;
    let data = {};
    try { data = JSON.parse(xhr.responseText || '{}'); } catch (_) {}

    if (xhr.status >= 200 && xhr.status < 300) {
      input.value = '';
      progBar.style.width = '100%';
      statusEl.innerText = isPc ? 'Sent to Mobile!' : 'Sent to PC!';
      setTimeout(() => {
        statusEl.innerText = '';
        progWrap.style.display = 'none';
        progBar.style.width = '0%';
      }, 2500);
    } else {
      progWrap.style.display = 'none';
      statusEl.innerText = '';
      alert('Upload failed (' + xhr.status + '): ' + (data.error || xhr.statusText));
    }
  };

  xhr.onerror = () => {
    btn.disabled = false;
    progWrap.style.display = 'none';
    statusEl.innerText = '';
    alert('Network error while uploading.');
  };

  xhr.ontimeout = () => {
    btn.disabled = false;
    progWrap.style.display = 'none';
    statusEl.innerText = '';
    alert('Upload timed out.');
  };

  xhr.send(formData);
}
