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
const io = new Server(server);

// Temporary upload folder
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) =>
    cb(null, Date.now() + '-' + file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_'))
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024, files: 30 }
});

app.use('/uploads', express.static(uploadDir));
app.use(express.json());

// Home page: Mobile -> PC only (Received panel on the right)
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Noor File transfer</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; max-width: 980px; margin: 20px auto; padding: 15px; background: #f4f6f9; color: #111827; }
    .layout { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
    @media (max-width: 780px) { .layout { grid-template-columns: 1fr; } }
    .card { background: #ffffff; padding: 20px; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); margin-bottom: 15px; text-align: center; }
    .dev { color: #4b5563; font-size: 13px; margin-top: 4px; font-weight: 600; }
    input, textarea, button { width: 100%; padding: 10px; margin: 8px 0; border-radius: 8px; border: 1px solid #cbd5e1; font-size: 14px; }
    button { background: #007bff; color: #fff; border: none; font-weight: bold; cursor: pointer; }
    button:hover { background: #0056b3; }
    button:disabled { background: #94a3b8; cursor: not-allowed; }
    .received-card { text-align: left; min-height: 420px; }
    #items { text-align: left; }
    .item { background: #eef3f8; padding: 10px; border-radius: 8px; margin: 8px 0; word-break: break-all; }
    .item a { color: #0b5ed7; font-weight: 600; }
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
        <div class="badge">Mobile → PC Only</div>
        <p id="status">Connecting...</p>
        <div id="qrBox">
          <p>Scan with your phone:</p>
          <img id="qr" src="" alt="QR Code" />
        </div>
      </div>

      <div class="card">
        <h3>Send Link or Text (Mobile → PC)</h3>
        <textarea id="textInput" rows="2" placeholder="Paste link or text from phone..."></textarea>
        <button onclick="sendText()">Send to PC</button>
      </div>

      <div class="card">
        <h3>Send File(s) (Mobile → PC)</h3>
        <input type="file" id="fileInput" multiple />
        <button id="uploadBtn" onclick="sendFile()">Upload &amp; Create Link</button>
        <div id="uploadStatus" class="status-msg"></div>
      </div>
    </div>

    <div class="right-col" id="receivedCol">
      <div class="card received-card">
        <h3>Received on PC (Cleared on Refresh)</h3>
        <div id="items"></div>
      </div>
    </div>
  </div>

  <script src="/socket.io/socket.io.js"></script>
  <script>
    const socket = io();
    const urlParams = new URLSearchParams(window.location.search);
    const room = urlParams.get('room') || Math.random().toString(36).substring(2, 8);
    const isPhone = urlParams.has('room');

    if (!isPhone) {
      const joinUrl = window.location.origin + '/?room=' + room;
      fetch('/qr?text=' + encodeURIComponent(joinUrl))
        .then(r => r.json())
        .then(data => { document.getElementById('qr').src = data.qr; });
    } else {
      document.getElementById('qrBox').style.display = 'none';
      document.getElementById('receivedCol').style.display = 'none';
    }

    socket.emit('join-room', room);
    socket.on('connect', () => {
      document.getElementById('status').innerText = 'Room active: ' + room;
    });

    function sendText() {
      const text = document.getElementById('textInput').value.trim();
      if (!text) return;
      socket.emit('send-text', { room, text });
      document.getElementById('textInput').value = '';
    }

    async function sendFile() {
      const input = document.getElementById('fileInput');
      const btn = document.getElementById('uploadBtn');
      const statusEl = document.getElementById('uploadStatus');

      if (!input.files || input.files.length === 0) {
        alert('Please select at least one file.');
        return;
      }

      btn.disabled = true;
      statusEl.innerText = 'Uploading...';

      try {
        const formData = new FormData();
        for (const file of input.files) {
          formData.append('files', file);
        }
        formData.append('room', room);

        const res = await fetch('/upload', { method: 'POST', body: formData });
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          statusEl.innerText = '';
          alert('Upload failed: ' + (data.error || res.status));
          return;
        }

        input.value = '';
        statusEl.innerText = 'Sent to PC!';
        setTimeout(() => { statusEl.innerText = ''; }, 3000);
      } catch (err) {
        statusEl.innerText = '';
        alert('Network error while uploading.');
      } finally {
        btn.disabled = false;
      }
    }

    // Only PC (non-room QR screen) displays received links/files
    if (!isPhone) {
      socket.on('receive-text', (text) => {
        const div = document.createElement('div');
        div.className = 'item';
        const isUrl = text.startsWith('http://') || text.startsWith('https://');
        div.innerHTML = isUrl
          ? '<a href="' + text + '" target="_blank">' + text + '</a>'
          : text;
        document.getElementById('items').prepend(div);
      });

      socket.on('receive-file', (file) => {
        const div = document.createElement('div');
        div.className = 'item';
        const fullUrl = window.location.origin + file.url;
        div.innerHTML =
          (file.isZip ? 'ZIP Link: ' : 'File Link: ') +
          '<a href="' + file.url + '" download="' + file.name + '">' + file.name + ' (Download)</a>' +
          '<div style="font-size:12px;color:#475569;margin-top:4px;">' + fullUrl + '</div>';
        document.getElementById('items').prepend(div);
      });
    }
  </script>
</body>
</html>
  `);
});

// QR endpoint
app.get('/qr', async (req, res) => {
  const qr = await QRCode.toDataURL(req.query.text || '');
  res.json({ qr });
});

// Upload endpoint (single file or multiple files -> .zip) with safe error handling
app.post('/upload', (req, res) => {
  upload.array('files', 30)(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload failed' });
    }
    const room = req.body.room;
    const files = req.files;
    if (!files || files.length === 0 || !room) {
      return res.status(400).json({ error: 'No files or room missing' });
    }

    if (files.length === 1) {
      const f = files[0];
      io.to(room).emit('receive-file', {
        name: f.originalname,
        url: '/uploads/' + f.filename,
        isZip: false
      });
      return res.json({ ok: true });
    }

    try {
      const zipName = 'noor-files-' + Date.now() + '.zip';
      const zipPath = path.join(uploadDir, zipName);
      const output = fs.createWriteStream(zipPath);
      const archive = archiver('zip', { zlib: { level: 6 } });

      output.on('close', () => {
        for (const f of files) {
          try { fs.unlinkSync(f.path); } catch (e) {}
        }
        io.to(room).emit('receive-file', {
          name: zipName,
          url: '/uploads/' + zipName,
          isZip: true
        });
        res.json({ ok: true });
      });

      archive.on('error', (zipErr) => {
        res.status(500).json({ error: zipErr.message || 'ZIP failed' });
      });

      archive.pipe(output);
      for (const f of files) {
        archive.file(f.path, { name: f.originalname });
      }
      await archive.finalize();
    } catch (e) {
      res.status(500).json({ error: e.message || 'Server ZIP error' });
    }
  });
});

// Socket.io events
io.on('connection', (socket) => {
  socket.on('join-room', (room) => socket.join(room));
  socket.on('send-text', ({ room, text }) => io.to(room).emit('receive-text', text));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on port ' + PORT));
