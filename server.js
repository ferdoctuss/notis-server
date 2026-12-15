
const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const webpush = require('web-push');
const fetch = require('node-fetch');

const app = express();
app.use(express.json());

// PERMISOS CORS
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');

    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }

    next();
});

// CREDENCIALES DESDE RENDER
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const publicVapidKey = process.env.publicVapidKey;
const privateVapidKey = process.env.privateVapidKey;

// CONFIGURAR WEB PUSH
webpush.setVapidDetails(
    'mailto:fernandoytbe25@gmail.com',
    publicVapidKey,
    privateVapidKey
);

// INICIAR BOT DE TELEGRAM
const bot = new TelegramBot(TELEGRAM_TOKEN, {
    polling: true
});

// CONFIGURACIÓN DE SUPABASE
const dbUrl = process.env.SUPABASE_URL;
const dbKey = process.env.SUPABASE_SECRET_KEY;

if (!dbUrl || !dbKey) {
    throw new Error('Faltan variables de Supabase');
}

// CONEXIÓN CON LA BASE DE DATOS
async function db(query = '', options = {}) {
    const response = await fetch(
        dbUrl.replace(/\/$/, '') +
        '/rest/v1/subscriptions' + query,
        {
            ...options,
            timeout: 15000,
            headers: {
                apikey: dbKey,
                'Content-Type': 'application/json',
                ...options.headers
            }
        }
    );

    if (!response.ok) {
        throw new Error('Supabase HTTP ' + response.status);
    }

    const text = await response.text();
    return text ? JSON.parse(text) : null;
}

// RECUPERAR TODOS LOS DISPOSITIVOS
async function listSubscriptions() {
    const rows = [];

    for (let offset = 0;;) {
        const page = await db(
            '?select=endpoint,subscription,updated_at' +
            '&order=endpoint&limit=500&offset=' + offset
        );

        rows.push(...page);

        if (!page.length) {
            return rows;
        }

        offset += page.length;
    }
}

// RUTA PARA UPTIMEROBOT
app.get('/', (req, res) => {
    res.status(200).send(
        'Servidor activo y funcionando 🚀'
    );
});

// REGISTRO Y RECUPERACIÓN DE DISPOSITIVOS
app.post('/subscribe', async (req, res) => {
    const sub = req.body;

    try {
        const url = new URL(sub.endpoint);
        const host = url.hostname;

        if (
            url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            url.port ||
            !(
                host === 'fcm.googleapis.com' ||
                host === 'updates.push.services.mozilla.com' ||
                host.endsWith('.push.apple.com') ||
                host.endsWith('.notify.windows.com') ||
                host === 'web.push.apple.com' ||
                host === 'push.services.mozilla.com'
            )
        ) {
            return res.status(400).json({
                error: 'Endpoint no admitido'
            });
        }

        if (
            !sub.keys ||
            !/^[A-Za-z0-9_-]{87}$/.test(sub.keys.p256dh || '') ||
            !/^[A-Za-z0-9_-]{22}$/.test(sub.keys.auth || '')
        ) {
            return res.status(400).json({
                error: 'Suscripción inválida'
            });
        }

    } catch (_) {
        return res.status(400).json({
            error: 'Suscripción inválida'
        });
    }

    try {
        await db('?on_conflict=endpoint', {
            method: 'POST',
            headers: {
                Prefer: 'resolution=merge-duplicates,return=minimal'
            },
            body: JSON.stringify({
                endpoint: sub.endpoint,
                subscription: sub,
                updated_at: new Date().toISOString()
            })
        });

        res.status(201).json({
            message: 'Suscrito correctamente'
        });

    } catch (e) {
        console.error(e.message);

        res.status(503).json({
            error: 'No se pudo guardar'
        });
    }
});

// COLA DE NOTIFICACIONES
let queue = Promise.resolve();

// RECIBIR MENSAJES DE TELEGRAM
bot.on('message', msg => {

    if (
        typeof msg.text !== 'string' ||
        msg.text.startsWith('/')
    ) {
        return;
    }

    queue = queue.then(async () => {

        // CONSULTAR DISPOSITIVOS EN SUPABASE
        const rows = await listSubscriptions();

        if (!rows.length) {
            return bot.sendMessage(
                msg.chat.id,
                '⚠️ No hay dispositivos vinculados actualmente.'
            );
        }

        await bot.sendMessage(
            msg.chat.id,
            `Enviando alerta a ${rows.length} dispositivo(s)...`
        );

        // CONTENIDO DE LA NOTIFICACIÓN
        const payload = JSON.stringify({
            title: 'ALERTA MTTO MAQUINARIA',
            body: msg.text
        });

        let sent = 0;
        let failed = 0;

        // ENVIAR A TODOS LOS DISPOSITIVOS
        for (const row of rows) {

            const host = new URL(row.endpoint).hostname;

            try {
                const result = await webpush.sendNotification(
                    row.subscription,
                    payload,
                    {
                        timeout: 15000,
                        urgency: 'high',
                        TTL: 86400
                    }
                );

                sent++;

                console.log(
                    "Push aceptado:",
                    host,
                    result.statusCode
                );

            } catch (e) {

                failed++;

                console.error(
                    "Push fallido:",
                    host,
                    e.statusCode || e.code || "Error de red"
                );

                // ELIMINAR SUSCRIPCIONES CADUCADAS
                if (
                    e.statusCode === 404 ||
                    e.statusCode === 410
                ) {
                    try {
                        await db(
                            '?endpoint=eq.' +
                            encodeURIComponent(row.endpoint) +
                            '&updated_at=eq.' +
                            encodeURIComponent(row.updated_at),
                            {
                                method: 'DELETE'
                            }
                        );

                    } catch (err) {
                        console.error(err.message);
                    }

                } else {
                    console.error(
                        'Push falló:',
                        e.statusCode || e.message
                    );
                }
            }
        }

        // CONFIRMACIÓN EN TELEGRAM
        await bot.sendMessage(
            msg.chat.id,
            `Aceptadas por servicio push: ${sent}. Fallidas: ${failed}.`
        );

    }).catch(async e => {

        console.error(e.message);

        try {
            await bot.sendMessage(
                msg.chat.id,
                '⚠️ Error al procesar la alerta.'
            );

        } catch (_) {}
    });
});

// INICIAR SERVIDOR
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `Servidor puente corriendo en el puerto ${PORT}`
    );
});
