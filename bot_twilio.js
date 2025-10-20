
const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');
const twilio = require('twilio');

// --- Configuración principal ---
import dotenv from 'dotenv';
dotenv.config();

const OLLAMA_URL = process.env.OLLAMA_URL;
const MODEL_NAME = process.env.MODEL_NAME;
const SYSTEM_PROMPT = process.env.SYSTEM_PROMPT;
const TWILIO_SID = process.env.TWILIO_SID;
const TWILIO_AUTH = process.env.TWILIO_AUTH;
const WHATSAPP_NUMBER = process.env.WHATSAPP_NUMBER;

// Inicializar cliente de Twilio
const client = twilio(TWILIO_SID, TWILIO_AUTH);
const app = express();
app.use(bodyParser.urlencoded({ extended: false }));

// --- Mapa para almacenar conversaciones (contexto) ---
const conversations = new Map();

// --- Función para consultar Ollama ---
async function askOllama(prompt, userId) {
    try {
        console.log(`🤖 Consultando Ollama para ${userId}...`);

        // Recuperar historial de conversación
        const prevContext = conversations.get(userId) || '';

        // Construir el prompt contextual
        const fullPrompt = `${SYSTEM_PROMPT}\n\n${prevContext}\nUsuario: ${prompt}\nAsistente:`;

        const response = await axios.post(
            OLLAMA_URL,
            {
                model: MODEL_NAME,
                prompt: fullPrompt,
                stream: false,
                options: {
                    temperature: 0.7,
                    num_predict: 200
                }
            },
            {
                headers: { 'Content-Type': 'application/json' },
                timeout: 60000
            }
        );

        const aiResponse = (response.data?.response || '').trim();

        // Guardar contexto actualizado
        conversations.set(userId, `${prevContext}\nUsuario: ${prompt}\nAsistente: ${aiResponse}`);

        console.log('✅ Respuesta generada por Ollama');
        return aiResponse || '⚠️ No obtuve respuesta del modelo.';
    } catch (error) {
        console.error('❌ Error con Ollama:', error.message);

        if (error.code === 'ECONNREFUSED')
            return '⚠️ No puedo conectar con Ollama. Verifica que esté corriendo.';
        if (error.code === 'ETIMEDOUT')
            return '⏱️ Tiempo de espera agotado. Intenta con algo más corto.';
        if (error.response?.status === 404)
            return `❌ Modelo "${MODEL_NAME}" no encontrado. Ejecuta: ollama list`;

        return '❌ Error interno. Revisa la consola del servidor.';
    }
}

// --- Endpoint principal de WhatsApp ---
app.post('/whatsapp', async (req, res) => {
    const from = req.body.From; 
    const body = req.body.Body?.trim();

    if (!body) {
        console.log('⏭️ Mensaje vacío ignorado');
        return res.sendStatus(200);
    }

    console.log(`\n📩 Nuevo mensaje de ${from}: ${body}`);

    let reply = '';

    // --- Comandos especiales ---
    const command = body.toLowerCase();

    if (command === '/help') {
        reply = '🤖 *Bot de Ollama con Twilio*\n\n' +
                'Envía cualquier mensaje y te responderé.\n\n' +
                'Comandos disponibles:\n' +
                '• /reset - Reiniciar conversación\n' +
                '• /help - Mostrar esta ayuda';
    } 
    else if (command === '/reset') {
        conversations.delete(from);
        reply = '🔄 Conversación reiniciada. ¡Empecemos de nuevo!';
    } 
    else {
        reply = await askOllama(body, from);
    }

    // --- Enviar respuesta al usuario ---
    try {
        await client.messages.create({
            from: WHATSAPP_NUMBER,
            to: from,
            body: reply
        });
        console.log('✅ Respuesta enviada con éxito');
    } catch (err) {
        console.error('❌ Error al enviar mensaje Twilio:', err.message);
    }

    res.sendStatus(200);
});

// --- Iniciar servidor ---
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log('🚀 Servidor Twilio + Ollama iniciado');
    console.log(`🌐 Escuchando en puerto ${PORT}`);
    console.log('💬 Esperando mensajes de WhatsApp...\n');
});
