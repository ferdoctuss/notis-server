const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const webpush = require('web-push');

const app = express();
app.use(express.json());

// --- PERMISOS CORS PARA EVITAR EL ERROR "LOAD FAILED" ---
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

// --- TUS CREDENCIALES FINALES Y REALES ---
const TELEGRAM_TOKEN = '8743146055:AAE1VyYsmjXkqjwTpxRg8Bgxgp7IBcbr44M'; 
const publicVapidKey = 'BN1XBI7tIkwCShqM8pv3-sDzRwODMCFFn4Rtl3yMcPJul8bXx2hZNv7IHnBLceOOfUlEbXXpUPpX9pFIc82Sg2s';
const privateVapidKey = 'qIv-hhGoTinXfb8E4o-jLNRjBBbexmxYY8FWGo3wOrE';

// Configurar Web Push
webpush.setVapidDetails(
    'mailto:fernandoytbe25@gmail.com',
    publicVapidKey,
    privateVapidKey
);

// Iniciar el Bot de Telegram
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
let savedSubscriptions = [];

// --- RUTA PARA QUE UPTIMEROBOT MANTENGA DESPIERTO EL SERVIDOR ---
app.get('/', (req, res) => {
    res.status(200).send('Servidor activo y funcionando 🚀');
});

// --- ENDPOINT DE SUSCRIPCIÓN LOCAL ---
app.post('/subscribe', (req, res) => {
    const subscription = req.body;
    
    // Evitar duplicados
    const existe = savedSubscriptions.some(sub => sub.endpoint === subscription.endpoint);
    if (!existe) {
        savedSubscriptions.push(subscription);
        console.log('¡Nuevo dispositivo suscrito localmente!');
    } else {
        console.log('El dispositivo ya estaba registrado.');
    }

    res.status(201).json({ message: 'Suscrito correctamente' });
});

// --- MENSAJES DESDE TELEGRAM ---
bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const mensajeTexto = msg.text;

    if (mensajeTexto.startsWith('/')) return;

    if (savedSubscriptions.length === 0) {
        bot.sendMessage(chatId, `⚠️ No hay dispositivos vinculados actualmente.`);
        return;
    }

    bot.sendMessage(chatId, `Enviando alerta a ${savedSubscriptions.length} dispositivo(s)...`);

    const payload = JSON.stringify({
        title: 'ALERTA MTTO MAQUINARIA',
        body: mensajeTexto
    });

    let suscripcionesActivas = [];

    for (let sub of savedSubscriptions) {
        try {
            await webpush.sendNotification(sub, payload);
            suscripcionesActivas.push(sub);
            console.log('Notificación enviada con éxito');
        } catch (error) {
            console.error('Error al enviar la notificación push:', error);
            // Si la app fue borrada (410 o 404), la purgamos de la memoria
            if (error.statusCode !== 410 && error.statusCode !== 404) {
                suscripcionesActivas.push(sub);
            } else {
                console.log('Dispositivo fantasma eliminado automáticamente.');
            }
        }
    }
    
    savedSubscriptions = suscripcionesActivas;
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor puente corriendo en el puerto ${PORT}`);
});
