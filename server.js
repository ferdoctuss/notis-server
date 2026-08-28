const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const webpush = require('web-push');

// --- GENERADOR DE LLAVES (Quita esto después de copiar tus llaves) ---
const nuevasLlaves = webpush.generateVAPIDKeys();
console.log('=== TUS NUEVAS LLAVES VALIDAS ===');
console.log('PUBLIC KEY:', nuevasLlaves.publicKey);
console.log('PRIVATE KEY:', nuevasLlaves.privateKey);
console.log('=================================');

const app = express();
app.use(express.json());

// --- TUS CREDENCIALES ---
const TELEGRAM_TOKEN = '8743146055:AAE1VyYsmjXkqjwTpxRg8Bgxgp7IBcbr44M'; 
const publicVapidKey = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuB-5-SqW1v9ceU3dK7kOvdVfc';
const privateVapidKey = '3PT1Tw-RgZ-R-286VvU2G2tC2h77a87_cO3qF1ZJ1cQ';

// Configurar Web Push con tus llaves VAPID
webpush.setVapidDetails(
    'mailto:fernandoytbe25@gmail.com',
    publicVapidKey,
    privateVapidKey
);

// Iniciar el Bot de Telegram
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// Almacenamiento temporal en memoria para las suscripciones de los celulares
let savedSubscriptions = [];

// Ruta para que tu App Web registre la suscripción del celular cuando presionen el botón
app.post('/subscribe', (req, res) => {
    const subscription = req.body;
    savedSubscriptions.push(subscription);
    console.log('¡Nuevo dispositivo suscrito:', subscription);
    res.status(201).json({ message: 'Suscrito correctamente' });
});

// Cuando tú le escribas un mensaje a tu bot en Telegram, este se enviará como Push
bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const mensajeTexto = msg.text;

    // Ignorar comandos de inicio u otros
    if (mensajeTexto.startsWith('/')) return;

    bot.sendMessage(chatId, `Enviando alerta a ${savedSubscriptions.length} dispositivo(s)...`);

    const payload = JSON.stringify({
        title: 'Alerta del Jefe / Sistema',
        body: mensajeTexto
    });

    // Enviar la notificación a todos los navegadores/celulares registrados
    for (let sub of savedSubscriptions) {
        try {
            await webpush.sendNotification(sub, payload);
            console.log('Notificación enviada con éxito');
        } catch (error) {
            console.error('Error al enviar la notificación push:', error);
        }
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor puente corriendo en el puerto ${PORT}`);
});
