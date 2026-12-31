const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const QRCode = require('qrcode');
const archiver = require('archiver');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);

// Keep-alive & timeout settings for Render proxies
server.keepAliveTimeout = 120000;
server.headersTimeout = 125000;
server.requestTimeout = 0;

const io = new Server(server, {
  pingTimeout: 60000,
  pingInterval: 25000,
  perMessageDeflate: false,
  transports: ['websocket', 'polling']
});

// Temporary upload folder
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const fileMeta = new Map(); // safeFilename -> { originalName, isZip }
const roomFiles = new Map(); // room -> Set(safeFilename)

function trackFile(room, filename, originalName, isZip = false) {
  fileMeta.set(filename, { originalName, isZip });
  if (!roomFiles.has(room)) roomFiles.set(room, new Set());
  roomFiles.get(room).add(filename);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const safeName = (file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '-' + safeName);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100 MB per file
    files: 30
  }
});

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({ ok: true });
});

// Fast streaming download with Range support
app.get('/download/:filename', (req, res) => {
  const filename = path.basename(req.params.filename || '');
  const filePath = path.join(uploadDir, filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).send('File expired or cleared.');
  }

  const stat = fs.statSync(filePath);
  const meta = fileMeta.get(filename);
  const downloadName = (meta && meta.originalName) || filename;
  const encodedName = encodeURIComponent(downloadName);

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${downloadName.replace(/"/g, '_')}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;

    if (isNaN(start) || isNaN(end) || start > end || end >= stat.size) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`);
      return res.end();
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', end - start + 1);

    const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 262144 });
    stream.on('error', () => res.end());
    stream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', stat.size);
  const stream = fs.createReadStream(filePath, { highWaterMark: 262144 });
  stream.on('error', () => res.end());
  stream.pipe(res);
});

// Home page: Mobile <-> PC Room
app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Noor File transfer</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; max-width: 1020px; margin: 20px auto; padding: 15px; background: #f4f6f9; color: #111827; }
    .layout { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
    @media (max-width: 780px) { .layout { grid-template-columns: 1fr; } }
    .card { background: #ffffff; padding: 20px; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); margin-bottom: 15px; text-align: center; }
    .dev { color: #4b5563; font-size: 13px; margin-top: 4px; font-weight: 600; }
    input, textarea, button { width: 100%; padding: 10px; margin: 8px 0; border-radius: 8px; border: 1px solid #cbd5e1; font-size: 14px; }
    button { background: #007bff; color: #fff; border: none; font-weight: bold; cursor: pointer; }
    button:hover { background: #0056b3; }
    button:disabled { background: #94a3b8; cursor: not-allowed; }
    .btn-pc { background: #0f766e; }
    .btn-pc:hover { background: #115e59; }
    .received-card { text-align: left; min-height: 260px; }
    .received-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .received-head h3 { margin: 0; }
    .clear-btn { width: auto; padding: 6px 12px; margin: 0; font-size: 12px; background: #dc2626; }
    .clear-btn:hover { background: #b91c1c; }
    #items { text-align: left; margin-top: 12px; }
    .item { background: #eef3f8; padding: 10px; border-radius: 8px; margin: 8px 0; word-break: break-all; }
    .item a { color: #0b5ed7; font-weight: 600; }
    .copy-link-btn { width: auto; padding: 4px 10px; margin: 6px 0 0; font-size: 12px; background: #334155; }
    .progress-wrap { width: 100%; height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; display: none; margin-top: 4px; }
    .progress-bar { height: 100%; width: 0%; background: #16a34a; transition: width 0.1s linear; }
    img#qr { max-width: 220px; margin: 10px auto; display: block; }
    .badge { display: inline-block; font-size: 12px; background: #dbeafe; color: #1e40af; padding: 3px 8px; border-radius: 999px; margin-bottom: 6px; font-weight: 600; }
    .status-msg { font-size: 13px; color: #334155; min-height: 18px; }
  </style>
</head>
<body>
  <div class="layout">
    <div class="left-col">
      <div class="card">
        <h2>Noor File transfer</h2>
        <div class="dev">Developer: Nuruzzaman Hossain</div>
        <div class="badge">Mobile &harr; PC Room (Turbo Mode)</div>
        <p id="status">Connecting...</p>
        <div id="qrBox">
          <p>Scan with your phone:</p>
          <img id="qr" src="" alt="QR Code" />
        </div>
      </div>

      <div class="card">
        <h3>Send Link or Text (Mobile &rarr; PC)</h3>
        <textarea id="textInput" rows="2" placeholder="Paste link or text from phone..."></textarea>
        <button id="sendTextBtn" type="button" onclick="sendText('m2p')">Send to PC</button>
        <div id="textStatus" class="status-msg"></div>
      </div>

      <div class="card">
        <h3>Send File(s) (Mobile &rarr; PC)</h3>
        <input type="file" id="fileInput" multiple />
        <button id="uploadBtn" type="button" onclick="sendFile('m2p')">Upload &amp; Create Link</button>
        <div class="progress-wrap" id="m2pProgWrap"><div class="progress-bar" id="m2pProgBar"></div></div>
        <div id="uploadStatus" class="status-msg"></div>
      </div>
    </div>

    <div class="right-col" id="rightCol">
      <div class="card" id="pcToMobileCard">
        <h3>Upload File(s) (PC &rarr; Mobile)</h3>
        <input type="file" id="pcFileInput" multiple />
        <button class="btn-pc" id="pcUploadBtn" type="button" onclick="sendFile('p2m')">Upload to Mobile</button>
        <div class="progress-wrap" id="p2mProgWrap"><div class="progress-bar" id="p2mProgBar"></div></div>
        <div id="pcUploadStatus" class="status-msg"></div>

        <h3 style="margin-top:14px;">Send Link or Text (PC &rarr; Mobile)</h3>
        <textarea id="pcTextInput" rows="2" placeholder="Paste link or text from PC..."></textarea>
        <button class="btn-pc" id="pcSendTextBtn" type="button" onclick="sendText('p2m')">Send to Mobile</button>
        <div id="pcTextStatus" class="status-msg"></div>
      </div>

      <div class="card received-card" id="receivedCol">
        <div class="received-head">
          <h3>Received on PC (Cleared on Refresh)</h3>
          <button class="clear-btn" type="button" onclick="clearList()">Clear</button>
        </div>
        <div id="items"></div>
      </div>
    </div>
  </div>

  <script src="/socket.io/socket.io.js"></script>
  <script>
    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800
    });

    const urlParams = new URLSearchParams(window.location.search);
    const room = urlParams.get('room') || Math.random().toString(36).substring(2, 8);
    const isPhone = urlParams.has('room');

    if (!isPhone) {
      const joinUrl = window.location.origin + '/?room=' + room;
      fetch('/qr?text=' + encodeURIComponent(joinUrl))
        .then(r => r.json())
        .then(data => { document.getElementById('qr').src = data.qr; })
        .catch(() => {});
    } else {
      document.getElementById('qrBox').style.display = 'none';
      document.getElementById('pcToMobileCard').style.display = 'none';
      document.getElementById('receivedCol').style.display = 'none';
    }

    socket.on('connect', () => {
      socket.emit('join-room', room);
      document.getElementById('status').innerText = 'Room active: ' + room;
    });

    socket.on('disconnect', () => {
      document.getElementById('status').innerText = 'Reconnecting... (Room: ' + room + ')';
    });

    function sendText(direction) {
      const isPc = direction === 'p2m';
      const el = document.getElementById(isPc ? 'pcTextInput' : 'textInput');
      const statusEl = document.getElementById(isPc ? 'pcTextStatus' : 'textStatus');
      const text = el.value.trim();
      if (!text) return;

      if (!socket.connected) {
        socket.connect();
        statusEl.innerText = 'Reconnecting...';
        return;
      }

      socket.emit('send-text', { room, direction, text });
      el.value = '';
      statusEl.innerText = 'Sent!';
      setTimeout(() => { statusEl.innerText = ''; }, 1500);
    }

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

      const formData = new FormData();
      for (const file of input.files) {
        formData.append('files', file);
      }
      formData.append('room', room);
      formData.append('direction', direction);

      btn.disabled = true;
      progWrap.style.display = 'block';
      progBar.style.width = '0%';
      statusEl.innerText = 'Uploading... 0%';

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
          statusEl.innerText = 'Uploading... ' + pct + '% (' + mbps + ' MB/s)';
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

    function clearList() {
      document.getElementById('items').innerHTML = '';
      fetch('/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room })
      }).catch(() => {});
    }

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
      try {
        document.execCommand('copy');
        done();
      } catch (_) {
        alert('Copy failed.');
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

    if (!isPhone) {
      socket.on('receive-text', ({ direction, text }) => {
        renderTextItem('items', text, direction === 'p2m' ? 'Sent to Mobile' : 'From Mobile');
      });

      socket.on('receive-file', ({ direction, file }) => {
        renderFileItem('items', file, direction === 'p2m' ? 'Sent to Mobile' : 'From Mobile');
      });
    } else {
      const phoneBox = document.createElement('div');
      phoneBox.className = 'card received-card';
      phoneBox.innerHTML = '<h3>Files &amp; Links from PC</h3><div id="phoneItems"></div>';
      document.querySelector('.left-col').appendChild(phoneBox);

      socket.on('receive-text', ({ direction, text }) => {
        if (direction === 'p2m') renderTextItem('phoneItems', text, 'From PC');
      });

      socket.on('receive-file', ({ direction, file }) => {
        if (direction === 'p2m') renderFileItem('phoneItems', file, 'From PC');
      });
    }
  </script>
</body>
</html>`);
});

app.get('/qr', async (req, res) => {
  try {
    const qr = await QRCode.toDataURL(req.query.text || '');
    res.json({ qr });
  } catch (e) {
    res.status(500).json({ error: 'QR generation failed' });
  }
});

app.post('/upload', (req, res) => {
  if (req.socket && typeof req.socket.setNoDelay === 'function') {
    req.socket.setNoDelay(true);
  }

  upload.array('files', 30)(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload failed' });
    }

    const room = req.body.room;
    const direction = req.body.direction === 'p2m' ? 'p2m' : 'm2p';
    const files = req.files;
    if (!files || files.length === 0 || !room) {
      return res.status(400).json({ error: 'No files or room missing' });
    }

    if (files.length === 1) {
      const f = files[0];
      trackFile(room, f.filename, f.originalname, false);
      io.to(room).emit('receive-file', {
        direction,
        file: {
          name: f.originalname,
          url: '/download/' + f.filename,
          isZip: false
        }
      });
      return res.status(200).json({ ok: true });
    }

    const zipName = 'noor-files-' + Date.now() + '.zip';
    const zipPath = path.join(uploadDir, zipName);
    const output = fs.createWriteStream(zipPath, { highWaterMark: 262144 });
    const archive = archiver('zip', { zlib: { level: 0 } });

    let responded = false;
    const fail = (msg) => {
      if (!responded) {
        responded = true;
        res.status(500).json({ error: msg });
      }
    };

    output.on('close', () => {
      for (const f of files) {
        try { fs.unlinkSync(f.path); } catch (_) {}
      }
      trackFile(room, zipName, zipName, true);
      io.to(room).emit('receive-file', {
        direction,
        file: {
          name: zipName,
          url: '/download/' + zipName,
          isZip: true
        }
      });
      if (!responded) {
        responded = true;
        res.status(200).json({ ok: true });
      }
    });

    output.on('error', (e) => fail(e.message || 'Write error'));
    archive.on('error', (e) => fail(e.message || 'ZIP error'));

    archive.pipe(output);
    for (const f of files) {
      archive.file(f.path, { name: f.originalname });
    }
    archive.finalize();
  });
});

app.post('/clear', (req, res) => {
  const room = req.body && req.body.room;
  if (room && roomFiles.has(room)) {
    for (const fname of roomFiles.get(room)) {
      fileMeta.delete(fname);
      try { fs.unlinkSync(path.join(uploadDir, fname)); } catch (_) {}
    }
    roomFiles.delete(room);
  }
  res.json({ ok: true });
});

io.on('connection', (socket) => {
  const rawSocket = socket.conn && socket.conn.transport && socket.conn.transport.socket;
  if (rawSocket && typeof rawSocket.setNoDelay === 'function') {
    rawSocket.setNoDelay(true);
  }
  socket.on('join-room', (room) => socket.join(room));
  socket.on('send-text', ({ room, direction, text }) => {
    if (room && typeof text === 'string') {
      io.to(room).emit('receive-text', {
        direction: direction === 'p2m' ? 'p2m' : 'm2p',
        text
      });
    }
  });
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on port ' + PORT));
