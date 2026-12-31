function copyToClipboard(val, btnEl) {
  const done = () => {
    if (!btnEl) return;
    const oldText = btnEl.innerText;
    btnEl.innerText = 'Copied!';
    setTimeout(() => { btnEl.innerText = oldText; }, 1500);
  };

  if (navigator.clipboard && window.isSecureContext && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(val).then(done).catch(() => fallbackCopy(val, done));
  } else {
    fallbackCopy(val, done);
  }
}

function fallbackCopy(val, done) {
  const ta = document.createElement('textarea');
  ta.value = val;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, ta.value.length);
  try {
    document.execCommand('copy');
    done();
  } catch (_) {
    alert('Copy failed. Please copy manually.');
  } finally {
    document.body.removeChild(ta);
  }
}

function renderTextItem(targetId, text, prefix) {
  const div = document.createElement('div');
  div.className = 'item';
  const isUrl = text.startsWith('http://') || text.startsWith('https://');
  const safeText = String(text).replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const btn = document.createElement('button');
  btn.className = 'copy-link-btn';
  btn.type = 'button';
  btn.innerText = 'Copy';
  btn.addEventListener('click', () => copyToClipboard(text, btn));

  div.innerHTML =
    (prefix ? '<strong>' + prefix + ':</strong> ' : '') +
    (isUrl ? '<a href="' + safeText + '" target="_blank" rel="noopener">' + safeText + '</a>' : safeText);

  const btnWrap = document.createElement('div');
  btnWrap.appendChild(btn);
  div.appendChild(btnWrap);

  document.getElementById(targetId).prepend(div);
}

function renderFileItem(targetId, file, prefix) {
  const div = document.createElement('div');
  div.className = 'item';
  const fullUrl = window.location.origin + file.url;

  const btn = document.createElement('button');
  btn.className = 'copy-link-btn';
  btn.type = 'button';
  btn.innerText = 'Copy Link';
  btn.addEventListener('click', () => copyToClipboard(fullUrl, btn));

  div.innerHTML =
    (prefix ? '<strong>' + prefix + '</strong> - ' : '') +
    (file.isZip ? 'ZIP Link: ' : 'File Link: ') +
    '<a href="' + file.url + '" download="' + file.name + '">' + file.name + ' (Download)</a>' +
    '<div style="font-size:12px;color:#475569;margin-top:4px;">' + fullUrl + '</div>';

  const btnWrap = document.createElement('div');
  btnWrap.appendChild(btn);
  div.appendChild(btnWrap);

  document.getElementById(targetId).prepend(div);
}
