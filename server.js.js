const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// টেম্পোরারি ফাইল রাখার ফোল্ডার
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } }); // সর্বোচ্চ ৫০ MB

app.use('/uploads', express.static(uploadDir));
app.use(express.json());

// হোম পেজ (PC ও মোবাইল উভয়ের জন্য)
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Quick QR Drop</title>
  <style>
    body { font-family: Arial, sans-serif; max-width: 500px; margin: 20px auto; padding: 15px; background: #f4f6f9; text-align: center; }
    .card { background: white; padding: 20px; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); margin-bottom: 15px; }
    input, textarea, button { width: 100%; padding: 10px; margin: 8px 0; border-radius: 8px; border: 1px solid #ccc; box-sizing: border-box; }
    button { background: #007bff; color: white; border: none; font-weight: bold; cursor: pointer; }
    button:hover { background: #0056b3; }
    #items { text-align: left; }
    .item { background: #eef3f8; padding: 10px; border-radius: 8px; margin: 8px 0; word-break: break-all; }
    img#qr { max-width: 220px; margin: 10px auto; display: block; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Quick QR Drop</h2>
    <p id="status">কানেক্ট হচ্ছে...</p>
    <div id="qrBox">
      <p>মোবাইল দিয়ে স্ক্যান করুন:</p>
      <img id="qr" src="" alt="QR Code" />
    </div>
  </div>

  <div class="card">
    <h3>লিংক বা টেক্সট পাঠান</h3>
    <textarea id="textInput" rows="2" placeholder="লিংক বা টেক্সট পেস্ট করুন..."></textarea>
    <button onclick="sendText()">পাঠান</button>
  </div>

  <div class="card">
    <h3>ফাইল পাঠান (সর্বোচ্চ ৫০ MB)</h3>
    <input type="file" id="fileInput" />
    <button onclick="sendFile()">ফাইল আপলোড করুন</button>
  </div>

  <div class="card">
    <h3>প্রাপ্ত ফাইল ও লিংক</h3>
    <div id="items"></div>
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
      document.getElementById('status').innerText = 'রুম চালু আছে: ' + room;
    });

    function sendText() {
      const text = document.getElementById('textInput').value.trim();
      if (!text) return;
      socket.emit('send-text', { room, text });
      document.getElementById('textInput').value = '';
    }

    function sendFile() {
      const input = document.getElementById('fileInput');
      if (!input.files[0]) return;
      const formData = new FormData();
      formData.append('file', input.files[0]);
      formData.append('room', room);
      fetch('/upload', { method: 'POST', body: formData })
        .then(() => { input.value = ''; });
    }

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
      div.innerHTML = 'ফাইল: <a href="' + file.url + '" download="' + file.name + '">' + file.name + ' (ডাউনলোড)</a>';
      document.getElementById('items').prepend(div);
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

// ফাইল আপলোড এন্ডপয়েন্ট
app.post('/upload', upload.single('file'), (req, res) => {
  const room = req.body.room;
  if (!req.file || !room) return res.status(400).send('Error');
  const fileUrl = '/uploads/' + req.file.filename;
  io.to(room).emit('receive-file', { name: req.file.originalname, url: fileUrl });
  res.json({ ok: true });
});

// Socket.io ইভেন্ট
io.on('connection', (socket) => {
  socket.on('join-room', (room) => socket.join(room));
  socket.on('send-text', ({ room, text }) => io.to(room).emit('receive-text', text));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on port ' + PORT));