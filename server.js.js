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

// টেম্পোরারি ফাইল রাখার ফোল্ডার
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

// রুম অনুযায়ী ফাইল ট্র্যাক করার জন্য (শুধু ডিলিট করার সুবিধার্থে, কোনো স্থায়ী সেভ নেই)
const roomFiles = new Map();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '-' + file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_'))
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024, files: 30 } // সর্বোচ্চ ১০০ MB, একসাথে ৩০টি ফাইল
});

app.use('/uploads', express.static(uploadDir));
app.use(express.json());

function trackFile(room, filename) {
  if (!roomFiles.has(room)) roomFiles.set(room, []);
  roomFiles.get(room).push(filename);
}

function clearRoomFiles(room) {
  const files = roomFiles.get(room) || [];
  for (const f of files) {
    const filePath = path.join(uploadDir, f);
    if (fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); } catch (e) {}
    }
  }
  roomFiles.delete(room);
}

// হোম পেজ (3D UI, আরবি + ইংরেজি)
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>نقل ملفات نور | Noor File transfer</title>
  <style>
    :root {
      --bg1: #0b1120;
      --bg2: #1e293b;
      --card: rgba(30, 41, 59, 0.78);
      --accent: #38bdf8;
      --accent2: #818cf8;
      --text: #f8fafc;
      --muted: #cbd5e1;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 18px;
      font-family: "Segoe UI", Tahoma, Arial, sans-serif;
      color: var(--text);
      background: radial-gradient(circle at top right, #1d4ed8, var(--bg1) 50%), radial-gradient(circle at bottom left, #0f766e, var(--bg2) 60%);
      min-height: 100vh;
      perspective: 1200px;
    }
    .container { max-width: 1100px; margin: 0 auto; }

    /* 3D Glass Card */
    .card {
      background: var(--card);
      backdrop-filter: blur(14px);
      border: 1px solid rgba(255,255,255,0.14);
      border-radius: 18px;
      padding: 18px;
      margin-bottom: 18px;
      box-shadow: 0 20px 40px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.2);
      transform-style: preserve-3d;
      transition: transform 0.25s ease, box-shadow 0.25s ease;
    }
    .card:hover {
      transform: translateY(-4px) rotateX(1deg);
      box-shadow: 0 26px 50px rgba(0,0,0,0.55);
    }

    .header { text-align: center; }
    .header h1 {
      margin: 0;
      font-size: 2rem;
      background: linear-gradient(90deg, #38bdf8, #a78bfa, #34d399);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      text-shadow: 0 4px 20px rgba(56,189,248,0.25);
    }
    .subtitle { color: var(--muted); font-size: 0.95rem; margin-top: 4px; }
    .status-pill {
      display: inline-block;
      margin-top: 10px;
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(52,211,153,0.18);
      border: 1px solid rgba(52,211,153,0.5);
      color: #6ee7b7;
      font-size: 0.85rem;
      font-weight: bold;
    }

    #qrBox img {
      width: 190px;
      height: 190px;
      border-radius: 14px;
      padding: 8px;
      background: #fff;
      margin: 12px auto 4px;
      display: block;
      box-shadow: 0 12px 30px rgba(0,0,0,0.5);
    }

    /* Dual Panel Grid */
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
    }
    @media (max-width: 768px) {
      .grid { grid-template-columns: 1fr; }
    }

    h2 {
      margin: 0 0 12px;
      font-size: 1.15rem;
      color: #e0f2fe;
      border-bottom: 1px solid rgba(255,255,255,0.12);
      padding-bottom: 8px;
    }
    label { display: block; font-size: 0.88rem; color: var(--muted); margin-bottom: 6px; }
    input[type="file"], textarea {
      width: 100%;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.2);
      background: rgba(15,23,42,0.75);
      color: #fff;
      margin-bottom: 10px;
      font-size: 0.92rem;
    }
    .btn {
      width: 100%;
      padding: 11px 14px;
      border: none;
      border-radius: 12px;
      font-weight: 700;
      font-size: 0.95rem;
      cursor: pointer;
      color: #0b1120;
      background: linear-gradient(135deg, #38bdf8, #818cf8);
      box-shadow: 0 6px 0 #1d4ed8, 0 12px 20px rgba(56,189,248,0.25);
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    .btn:active {
      transform: translateY(4px);
      box-shadow: 0 2px 0 #1d4ed8;
    }
    .btn-clear {
      background: linear-gradient(135deg, #f87171, #dc2626);
      color: #fff;
      box-shadow: 0 6px 0 #991b1b, 0 12px 20px rgba(239,68,68,0.25);
      max-width: 340px;
      margin: 0 auto;
      display: block;
    }
    .btn-clear:active { box-shadow: 0 2px 0 #991b1b; }

    .feed {
      margin-top: 12px;
      max-height: 260px;
      overflow-y: auto;
      text-align: right;
    }
    .item {
      background: rgba(15,23,42,0.75);
      border-right: 4px solid var(--accent);
      padding: 10px 12px;
      border-radius: 10px;
      margin-bottom: 8px;
      word-break: break-all;
      font-size: 0.92rem;
    }
    .item a {
      color: #7dd3fc;
      font-weight: bold;
      text-decoration: none;
    }
    .item a:hover { text-decoration: underline; }

    /* Heavy Animated Developer Badge */
    .dev-wrap {
      text-align: center;
      margin: 22px 0 6px;
    }
    .dev-badge {
      display: inline-block;
      padding: 12px 26px;
      border-radius: 999px;
      font-weight: 800;
      font-size: 1.05rem;
      letter-spacing: 0.8px;
      color: #fff;
      background: linear-gradient(270deg, #0ea5e9, #8b5cf6, #ec4899, #10b981, #0ea5e9);
      background-size: 400% 400%;
      box-shadow: 0 0 25px rgba(56,189,248,0.55), 0 8px 20px rgba(0,0,0,0.45);
      animation: gradientFlow 6s ease infinite, float3D 3.2s ease-in-out infinite;
    }
    @keyframes gradientFlow {
      0% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
      100% { background-position: 0% 50%; }
    }
    @keyframes float3D {
      0%, 100% { transform: translateY(0) scale(1); }
      50% { transform: translateY(-6px) scale(1.03); }
    }
  </style>
</head>
<body>
  <div class="container">
    <!-- Header & QR -->
    <div class="card header">
      <h1>نقل ملفات نور</h1>
      <div class="subtitle">Noor File transfer • سريع وآمن (Fast &amp; Private)</div>
      <div class="status-pill" id="status">جاري الاتصال... | Connecting...</div>
      <div id="qrBox">
        <p style="margin:10px 0 0; font-size:0.9rem;">امسح رمز QR بالهاتف | Scan QR code with your phone:</p>
        <img id="qr" src="" alt="QR Code" />
      </div>
    </div>

    <!-- Dual Panels -->
    <div class="grid">
      <!-- Mobile -> PC -->
      <div class="card">
        <h2>من الهاتف إلى الكمبيوتر | Mobile → PC</h2>
        <label>اختر صورة أو عدة ملفات (تتحول إلى ملف ZIP تلقائياً) | Choose image(s) or files (auto-ZIP if multiple):</label>
        <input type="file" id="m2pFiles" multiple />
        <button class="btn" onclick="uploadFiles('m2p')">رفع الملفات إلى الكمبيوتر | Upload to PC</button>

        <label style="margin-top:12px;">إرسال نص أو رابط | Send Text or Link:</label>
        <textarea id="m2pText" rows="2" placeholder="الصق النص أو الرابط هنا... | Paste text or link here..."></textarea>
        <button class="btn" onclick="sendText('m2p')">إرسال إلى الكمبيوتر | Send to PC</button>

        <div class="feed" id="m2pFeed"></div>
      </div>

      <!-- PC -> Mobile -->
      <div class="card">
        <h2>من الكمبيوتر إلى الهاتف | PC → Mobile</h2>
        <label>اختر صورة أو عدة ملفات (تتحول إلى ملف ZIP تلقائياً) | Choose image(s) or files (auto-ZIP if multiple):</label>
        <input type="file" id="p2mFiles" multiple />
        <button class="btn" onclick="uploadFiles('p2m')">رفع الملفات إلى الهاتف | Upload to Mobile</button>

        <label style="margin-top:12px;">إرسال نص أو رابط | Send Text or Link:</label>
        <textarea id="p2mText" rows="2" placeholder="الصق النص أو الرابط هنا... | Paste text or link here..."></textarea>
        <button class="btn" onclick="sendText('p2m')">إرسال إلى الهاتف | Send to Mobile</button>

        <div class="feed" id="p2mFeed"></div>
      </div>
    </div>

    <!-- Clear Button -->
    <div class="card" style="text-align:center;">
      <button class="btn btn-clear" onclick="clearAll()">مسح الكل وحذف الملفات | Clear All &amp; Delete Files</button>
    </div>

    <!-- Animated Developer Name -->
    <div class="dev-wrap">
      <div class="dev-badge">⚡ Developer: Nuruzzaman Hossain | المطور: نور الزمان حسين ⚡</div>
    </div>
  </div>

  <script src="/socket.io/socket.io.js"></script>
  <script>
    const socket = io();
    const urlParams = new URLSearchParams(window.location.search);
    let room = urlParams.get('room');

    if (!room) {
      room = Math.random().toString(36).substring(2, 8);
      const joinUrl = window.location.origin + '/?room=' + room;
      fetch('/qr?text=' + encodeURIComponent(joinUrl))
        .then(r => r.json())
        .then(data => { document.getElementById('qr').src = data.qr; });
    } else {
      document.getElementById('qrBox').style.display = 'none';
    }

    socket.emit('join-room', room);
    socket.on('connect', () => {
      document.getElementById('status').innerText = 'الغرفة نشطة | Active Room: ' + room;
    });

    function sendText(channel) {
      const el = document.getElementById(channel + 'Text');
      const text = el.value.trim();
      if (!text) return;
      socket.emit('send-text', { room, channel, text });
      el.value = '';
    }

    function uploadFiles(channel) {
      const input = document.getElementById(channel + 'Files');
      if (!input.files || input.files.length === 0) return;
      const formData = new FormData();
      for (const file of input.files) {
        formData.append('files', file);
      }
      formData.append('room', room);
      formData.append('channel', channel);
      fetch('/upload', { method: 'POST', body: formData })
        .then(() => { input.value = ''; });
    }

    function clearAll() {
      socket.emit('clear-room', room);
    }

    socket.on('receive-text', ({ channel, text }) => {
      const feed = document.getElementById(channel + 'Feed');
      const div = document.createElement('div');
      div.className = 'item';
      const isUrl = text.startsWith('http://') || text.startsWith('https://');
      div.innerHTML = isUrl
        ? '🔗 <a href="' + text + '" target="_blank">' + text + '</a>'
        : '💬 ' + text;
      feed.prepend(div);
    });

    socket.on('receive-file', ({ channel, name, url }) => {
      const feed = document.getElementById(channel + 'Feed');
      const div = document.createElement('div');
      div.className = 'item';
      div.innerHTML = '📦 <a href="' + url + '" download="' + name + '">' + name + ' (تحميل | Download)</a>';
      feed.prepend(div);
    });

    socket.on('room-cleared', () => {
      document.getElementById('m2pFeed').innerHTML = '';
      document.getElementById('p2mFeed').innerHTML = '';
    });
  </script>
</body>
</html>
  `);
});

// QR কোড জেনারেট এন্ডপয়েন্ট
app.get('/qr', async (req, res) => {
  const qr = await QRCode.toDataURL(req.query.text || '');
  res.json({ qr });
});

// এক বা একাধিক ফাইল আপলোড এন্ডপয়েন্ট (একাধিক হলে অটোমেটিক ZIP)
app.post('/upload', upload.array('files', 30), async (req, res) => {
  const { room, channel } = req.body;
  const files = req.files;
  if (!files || files.length === 0 || !room || !channel) {
    return res.status(400).send('Error');
  }

  if (files.length === 1) {
    const f = files[0];
    trackFile(room, f.filename);
    io.to(room).emit('receive-file', {
      channel,
      name: f.originalname,
      url: '/uploads/' + f.filename
    });
    return res.json({ ok: true });
  }

  // একাধিক ফাইল হলে ZIP বানানো
  const zipName = `noor-files-${Date.now()}.zip`;
  const zipPath = path.join(uploadDir, zipName);
  const output = fs.createWriteStream(zipPath);
  const archive = archiver('zip', { zlib: { level: 6 } });

  output.on('close', () => {
    // মূল ফাইলগুলো মুছে শুধু zip রাখি (প্রাইভেসি ও স্পেস বাঁচাতে)
    for (const f of files) {
      try { fs.unlinkSync(f.path); } catch (e) {}
    }
    trackFile(room, zipName);
    io.to(room).emit('receive-file', {
      channel,
      name: zipName,
      url: '/uploads/' + zipName
    });
    res.json({ ok: true });
  });

  archive.on('error', (err) => res.status(500).send(err.message));
  archive.pipe(output);
  for (const f of files) {
    archive.file(f.path, { name: f.originalname });
  }
  await archive.finalize();
});

// Socket.io ইভেন্ট
io.on('connection', (socket) => {
  socket.on('join-room', (room) => socket.join(room));
  socket.on('send-text', ({ room, channel, text }) => {
    io.to(room).emit('receive-text', { channel, text });
  });
  socket.on('clear-room', (room) => {
    clearRoomFiles(room);
    io.to(room).emit('room-cleared');
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on port ' + PORT));
