const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcryptjs');  // Usar bcrypt para hashear contraseñas
const mysql = require('mysql');
require('dotenv').config();

const app = express();

// Simple request logger to help debugging which server receives requests
app.use((req, res, next) => {
  try {
    console.log(new Date().toISOString(), req.method, req.originalUrl, 'Host:', req.headers.host);
  } catch (e) { /* ignore logging errors */ }
  next();
});

// Configuración de CORS para permitir solicitudes desde localhost:5500 y 127.0.0.1:5500
app.use(cors({
  origin: ['http://localhost:5500', 'http://127.0.0.1:5500'],  // Permitimos ambos orígenes
  methods: 'GET,POST',
  allowedHeaders: 'Content-Type'
}));

app.use(bodyParser.json());

// Servir la raíz del proyecto (para que /HTML/email.html y /HTML/reset.html funcionen)
app.use(express.static(path.join(__dirname, '..')));

// Almacenamiento simple en archivo JSON para las notas (boletin)
const fs = require('fs').promises;
const dataDir = path.join(__dirname, '..', 'data');
const boletinFile = path.join(dataDir, 'boletin.json');

// Helper para leer/guardar
async function readBoletin() {
  try {
    const txt = await fs.readFile(boletinFile, 'utf8');
    return JSON.parse(txt || '[]');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeBoletin(arr) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(boletinFile, JSON.stringify(arr, null, 2), 'utf8');
}

// Usuarios (registro) - archivo separado
const usuariosFile = path.join(dataDir, 'usuarios.json');

async function readUsuarios() {
  try {
    const txt = await fs.readFile(usuariosFile, 'utf8');
    return JSON.parse(txt || '[]');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeUsuarios(arr) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(usuariosFile, JSON.stringify(arr, null, 2), 'utf8');
}

// MYSQL optional connection (if environment variables provided)
let pool = null;
if (process.env.MYSQL_HOST && process.env.MYSQL_USER && process.env.MYSQL_DATABASE) {
  pool = mysql.createPool({
    connectionLimit: 5,
    host: process.env.MYSQL_HOST,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE,
    port: process.env.MYSQL_PORT ? Number(process.env.MYSQL_PORT) : 3306,
    multipleStatements: false
  });

  // quick test connection
  pool.getConnection((err, conn) => {
    if (err) {
      console.warn('MySQL pool creation failed, falling back to JSON storage:', err.message);
      pool = null;
    } else {
      console.log('MySQL pool established');
      conn.release();
    }
  });
}

// Endpoint para crear una nota/registro de boletín
app.post('/api/boletin', async (req, res) => {
  const { alumno, materia, curso, notas, informe } = req.body || {};
  if (!alumno || !materia || !curso || !notas || !informe) {
    return res.status(400).json({ ok: false, error: 'Faltan campos obligatorios' });
  }

  try {
    const list = await readBoletin();
    const entry = {
      id: Date.now(),
      alumno: String(alumno),
      materia: String(materia),
      curso: String(curso),
      notas: String(notas),
      informe: String(informe),
      createdAt: new Date().toISOString()
    };
    list.push(entry);
    await writeBoletin(list);
    return res.json({ ok: true, entry });
  } catch (err) {
    console.error('Error guardando boletin:', err);
    return res.status(500).json({ ok: false, error: 'Error guardando datos' });
  }
});

// Debug endpoint: devuelve info sobre la petición recibida
app.all('/api/debug', async (req, res) => {
  try {
    console.log('--- DEBUG REQUEST ---');
    console.log('Time:', new Date().toISOString());
    console.log('Method:', req.method);
    console.log('URL:', req.originalUrl);
    console.log('Headers:', req.headers);
    // Attempt to log raw body if present
    console.log('Body:', req.body);
    console.log('--- END DEBUG ---');
    return res.json({ ok: true, method: req.method, url: req.originalUrl, headers: req.headers, body: req.body });
  } catch (err) {
    console.error('Debug endpoint error:', err);
    return res.status(500).json({ ok: false, error: 'debug error' });
  }
});

// Endpoint para obtener todos los registros del boletín
app.get('/api/boletin', async (req, res) => {
  try {
    const list = await readBoletin();
    return res.json({ ok: true, data: list });
  } catch (err) {
    console.error('Error leyendo boletin:', err);
    return res.status(500).json({ ok: false, error: 'Error leyendo datos' });
  }
});

// Endpoint para registrar usuarios
app.post('/api/registro', async (req, res) => {
  const { nombre, dni, email, telefono, usuario, contrasena, curso } = req.body || {};
  if (!nombre || !email || !usuario || !contrasena) {
    return res.status(400).json({ ok: false, error: 'Faltan campos obligatorios' });
  }

  try {
    // Hash password before storing
    const hashed = await bcrypt.hash(String(contrasena), 10);
    // Require a MySQL pool: do not fallback to JSON when the user asked to store in DB
    if (!pool) {
      console.error('MySQL pool not available - cannot save registro');
      return res.status(500).json({ ok: false, error: 'Base de datos no configurada. Configure .env y asegure que MySQL está en ejecución.' });
    }

    // Insert into MySQL table `usuarios`
    const sql = 'INSERT INTO `usuarios` (`NombreyApellido`,`DNI`,`Email`,`Contraseña`,`Curso`) VALUES (?,?,?,?,?)';
    const params = [String(nombre), String(dni || ''), String(email), String(hashed), String(curso || '')];
    return pool.query(sql, params, (err, result) => {
      if (err) {
        console.error('MySQL insert error:', err);
        return res.status(500).json({ ok: false, error: 'Error guardando en base de datos', details: err.message });
      }
      return res.json({ ok: true, entry: { id: result.insertId, nombre, dni, email, usuario, curso } });
    });
  } catch (err) {
    console.error('Error guardando registro:', err);
    return res.status(500).json({ ok: false, error: 'Error guardando datos' });
  }
});

// Endpoint para ver usuarios (solo para debug)
app.get('/api/usuarios', async (req, res) => {
  try {
    if (!pool) {
      return res.status(500).json({ ok: false, error: 'Base de datos no disponible' });
    }

    return pool.query('SELECT * FROM `usuarios` ORDER BY `ID_Usuarios` DESC LIMIT 500', (err, rows) => {
      if (err) {
        console.error('MySQL select error:', err);
        return res.status(500).json({ ok: false, error: 'Error leyendo usuarios desde BD', details: err.message });
      }
      return res.json({ ok: true, data: rows });
    });
  } catch (err) {
    console.error('Error leyendo usuarios:', err);
    return res.status(500).json({ ok: false, error: 'Error leyendo usuarios' });
  }
});

// Almacenamiento en memoria para demo (usar BD en producción)
const tokens = new Map();
const users = new Map();
users.set('demo@ejemplo.com', { email: 'demo@ejemplo.com', password: 'hashed-pass' });

// Crear un transporter usando las credenciales SMTP tradicionales
async function createTransporter() {
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',    
    port: 587,                
    secure: false,            
    auth: {
      user: 'giulianaouteda33@gmail.com', 
      pass: 'jefv azrn jazs trsb'  // Usar contraseña de aplicación, NO la contraseña de Gmail directamente
    }
  });
  return transporter;
}

// Ruta para solicitar restablecimiento de contraseña
app.post('/api/request-reset', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ ok: false, error: 'Email requerido' });

  // Generar token y guardarlo (en producción: asociarlo a usuario en BD)
  const token = crypto.randomBytes(24).toString('hex');
  const expires = Date.now() + 1000 * 60 * 60; // El token expira en 1 hora
  tokens.set(token, { email, expires });

  const resetUrl = `${'http://localhost:3000'}/HTML/reset.html?token=${token}&email=${encodeURIComponent(email)}`;

  try {
    const transporter = await createTransporter(); 
    const info = await transporter.sendMail({
      from: 'giulianaouteda33@gmail.com',  
      to: email,                  
      subject: 'Restablecer contraseña',
      text: `Solicitaste restablecer tu contraseña. Usa este enlace: ${resetUrl}`,
      html: `<p>Solicitaste restablecer tu contraseña. <a href="${resetUrl}">Haz clic aquí para restablecerla</a></p>`
    });

    // Si el correo se envió correctamente
    console.log('Correo de restablecimiento enviado:', info);
    return res.json({ ok: true, message: 'Correo enviado con éxito' });
  } catch (err) {
    console.error('Error enviando correo:', err.message);  // Asegúrate de que el error sea más claro
    return res.status(500).json({ ok: false, error: 'Error enviando correo', details: err.message });
  }
});

// Verificar el token para permitir restablecimiento de contraseña
app.get('/api/verify-token', (req, res) => {
  const { token } = req.query;
  const data = tokens.get(token);
  if (!data || data.expires < Date.now()) return res.json({ ok: false });
  return res.json({ ok: true, email: data.email });
});

// Restablecer la contraseña
app.post('/api/reset-password', async (req, res) => {
  const { token, newPassword } = req.body;

  if (!token || !newPassword) {
    return res.status(400).json({ ok: false, error: 'Token y nueva contraseña requeridos' });
  }

  const data = tokens.get(token);
  if (!data || data.expires < Date.now()) {
    return res.status(400).json({ ok: false, error: 'Token inválido o expirado' });
  }

  // Hashear la nueva contraseña antes de almacenarla
  const hashedPassword = await bcrypt.hash(newPassword, 10);

  // Actualizar la contraseña en la base de datos (en este caso en la memoria)
  const user = users.get(data.email) || { email: data.email };
  user.password = hashedPassword;  // Almacenar la contraseña hasheada
  users.set(data.email, user);

  // Eliminar el token para que no se pueda usar nuevamente
  tokens.delete(token);

  return res.json({ ok: true, message: 'Contraseña restablecida correctamente' });
});

// Iniciar servidor en el puerto 3000
const PORT = 3000;
app.listen(PORT, () => console.log(`API en http://localhost:${PORT}`));

