const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const webpush = require('web-push');
const fetch = require('node-fetch'); // Requerido para conectar con JSONBin

const app = express();
app.use(express.json());

// --- CREDENCIALES DE JSONBIN ---
const BIN_ID = '6a91bf78f5f4af5e294ea621';
const MASTER_KEY = '$2a$10$JspdquIfBQ6Ytpk5b91YUeggFUx2xJrbAGLrGPTNkT6tjPnIXqs/2';

// --- PERMISOS CORS PARA EVITAR EL ERROR "LOAD FAILED" ---
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT');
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

// --- FUNCIONES PARA LA BASE DE DATOS EN LA NUBE (JSONBIN) ---
async function obtenerSuscripciones() {
    try {
        const response = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}/latest`, {
            headers: { 'X-Master-Key': MASTER_KEY }
        });
        const data = await response.json();
        return data.record.subscriptions || [];
    } catch (error) {
        console.error('Error al leer de JSONBin:', error);
        return [];
    }
}

async function guardarSuscripciones(subs) {
    try {
        await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Master-Key': MASTER_KEY
            },
            body: JSON.stringify({ subscriptions: subs })
        });
    } catch (error) {
        console.error('Error al guardar en JSONBin:', error);
    }
}

// --- ENDPOINT DE SUSCRIPCIÓN ---
app.post('/subscribe', async (req, res) => {
    const subscription = req.body;
    
    let savedSubscriptions = await obtenerSuscripciones();
    
    // Evitar duplicados revisando el endpoint único del dispositivo
    const existe = savedSubscriptions.some(sub => sub.endpoint === subscription.endpoint);
    if (!existe) {
        savedSubscriptions.push(subscription);
        await guardarSuscripciones(savedSubscriptions);
        console.log('¡Nuevo dispositivo suscrito y guardado en la nube!');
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

    let savedSubscriptions = await obtenerSuscripciones();

    if (savedSubscriptions.length === 0) {
        bot.sendMessage(chatId, `⚠️ No hay dispositivos vinculados en la nube.`);
        return;
    }

    bot.sendMessage(chatId, `Enviando alerta a ${savedSubscriptions.length} dispositivo(s)...`);

    const payload = JSON.stringify({
        title: 'ALERTA MTTO MAQUINARIA',
        body: mensajeTexto
    });

    let suscripcionesActivas = [];
    let huboCambios = false;

    for (let sub of savedSubscriptions) {
        try {
            await webpush.sendNotification(sub, payload);
            suscripcionesActivas.push(sub);
            console.log('Notificación enviada con éxito');
        } catch (error) {
            console.error('Error al enviar la notificación push:', error);
            // Si Apple rechaza porque la app fue borrada (410 o 404), la limpiamos
            if (error.statusCode === 410 || error.statusCode === 404) {
                console.log('Dispositivo fantasma detectado y purgado de la nube.');
                huboCambios = true;
            } else {
                suscripcionesActivas.push(sub);
            }
        }
    }

    // Actualizar la nube si algún dispositivo fantasma fue eliminado
    if (huboCambios || savedSubscriptions.length !== suscripcionesActivas.length) {
        await guardarSuscripciones(suscripcionesActivas);
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor puente corriendo en el puerto ${PORT}`);
});
