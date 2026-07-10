import { CreateMLCEngine } from "https://esm.run/@mlc-ai/web-llm";

// --- Estado y Configuración ---
const SELECTED_MODEL = "Llama-3.2-1B-Instruct-q4f32_1-MLC";
let engine;
let isConnected = false;
let knowledgeBase = [];
let conversationHistory = [];

// Elementos del DOM
const chatHistory = document.getElementById('chat-history');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');
const statusIndicator = document.getElementById('connection-status');
const knowledgeList = document.getElementById('knowledge-list');
const sidebar = document.getElementById('sidebar');

// Elementos WebLLM UI
const statusText = document.getElementById('model-status-text');
const progressBar = document.getElementById('model-progress');

// --- Base de Datos Local (IndexedDB) ---
const DB_STORE = 'ollama-pwa-data';

async function loadKnowledge() {
    const data = await idbKeyval.get('knowledge', idbKeyval.createStore(DB_STORE, 'store'));
    knowledgeBase = data || [];
    renderKnowledgeList();
}

async function saveKnowledge() {
    await idbKeyval.set('knowledge', knowledgeBase, idbKeyval.createStore(DB_STORE, 'store'));
    renderKnowledgeList();
}

// --- Interfaz: Sidebar y Conocimiento ---
document.getElementById('open-sidebar-btn').addEventListener('click', () => {
    sidebar.classList.add('open');
});
document.getElementById('close-sidebar-btn').addEventListener('click', () => {
    sidebar.classList.remove('open');
});

document.getElementById('add-knowledge-btn').addEventListener('click', async () => {
    const titleInput = document.getElementById('new-knowledge-title');
    const contentInput = document.getElementById('new-knowledge-content');
    
    if (titleInput.value.trim() && contentInput.value.trim()) {
        knowledgeBase.push({
            id: Date.now().toString(),
            title: titleInput.value.trim(),
            content: contentInput.value.trim()
        });
        titleInput.value = '';
        contentInput.value = '';
        await saveKnowledge();
    }
});

function renderKnowledgeList() {
    knowledgeList.innerHTML = '';
    knowledgeBase.forEach(item => {
        const div = document.createElement('div');
        div.className = 'knowledge-item';
        div.innerHTML = `
            <h4>${item.title}</h4>
            <p>${item.content}</p>
            <button class="delete-knowledge" onclick="deleteKnowledge('${item.id}')">&times;</button>
        `;
        knowledgeList.appendChild(div);
    });
}

window.deleteKnowledge = async (id) => {
    knowledgeBase = knowledgeBase.filter(k => k.id !== id);
    await saveKnowledge();
};

// --- Importar / Exportar ---
document.getElementById('export-btn').addEventListener('click', () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(knowledgeBase));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "conocimiento_ia.json");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
});

document.getElementById('import-btn').addEventListener('click', () => {
    document.getElementById('import-file').click();
});

document.getElementById('import-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const imported = JSON.parse(event.target.result);
                if (Array.isArray(imported)) {
                    knowledgeBase = imported;
                    await saveKnowledge();
                    alert('Conocimiento importado con éxito');
                }
            } catch (err) {
                alert('Error al leer el archivo JSON');
            }
        };
        reader.readAsText(file);
    }
});

// --- WebLLM Engine Initialization ---
async function initializeWebLLM() {
    try {
        statusText.textContent = "Preparando modelo (Llama 3.2 1B)...";
        
        // Callback para el progreso de descarga de WebLLM
        const initProgressCallback = (initProgress) => {
            const progress = Math.round(initProgress.progress * 100);
            progressBar.style.width = `${progress}%`;
            statusText.textContent = initProgress.text;
        };

        engine = await CreateMLCEngine(SELECTED_MODEL, { initProgressCallback });
        
        isConnected = true;
        statusIndicator.textContent = 'Conectado (WebGPU)';
        statusIndicator.className = 'status-indicator online';
        statusText.textContent = "Modelo listo";
        progressBar.style.width = "100%";
        progressBar.style.backgroundColor = "var(--success)";
        
    } catch (e) {
        console.error(e);
        isConnected = false;
        statusIndicator.textContent = 'Error WebGPU';
        statusIndicator.className = 'status-indicator offline';
        statusText.textContent = "Error al iniciar WebGPU o el modelo.";
        progressBar.style.backgroundColor = "var(--danger)";
    }
}

// --- Chat ---
function appendMessage(role, content) {
    const div = document.createElement('div');
    div.className = `message ${role}-msg`;
    const inner = document.createElement('div');
    inner.className = 'msg-content';
    
    // Parse markdown basics
    inner.innerHTML = content.replace(/\n/g, '<br>');
    div.appendChild(inner);
    chatHistory.appendChild(div);
    chatHistory.scrollTop = chatHistory.scrollHeight;
}

function getSystemPrompt() {
    if (knowledgeBase.length === 0) return "Eres un asistente de IA útil y conciso.";
    
    let prompt = "Eres un asistente de IA experto. Tienes el siguiente conocimiento y reglas que DEBES seguir estrictamente:\n\n";
    knowledgeBase.forEach(k => {
        prompt += `- ${k.title}: ${k.content}\n`;
    });
    return prompt;
}

async function sendMessage() {
    const text = userInput.value.trim();
    if (!text) return;
    
    if (!isConnected || !engine) {
        alert("El motor de IA todavía se está descargando o inicializando. Espera a que termine.");
        return;
    }

    userInput.value = '';
    appendMessage('user', text);
    
    const sysPrompt = getSystemPrompt();
    const messages = [
        { role: 'system', content: sysPrompt },
        ...conversationHistory,
        { role: 'user', content: text }
    ];

    conversationHistory.push({ role: 'user', content: text });
    
    const typingId = Date.now();
    const div = document.createElement('div');
    div.className = `message ai-msg`;
    div.id = `msg-${typingId}`;
    div.innerHTML = `<div class="msg-content">Procesando con tu GPU local...</div>`;
    chatHistory.appendChild(div);
    chatHistory.scrollTop = chatHistory.scrollHeight;

    try {
        // Enviar a WebLLM
        const reply = await engine.chat.completions.create({
            messages: messages,
            temperature: 0.7
        });
        
        const finalContent = reply.choices[0].message.content;
        document.getElementById(`msg-${typingId}`).innerHTML = `<div class="msg-content">${finalContent.replace(/\n/g, '<br>')}</div>`;
        conversationHistory.push({ role: 'assistant', content: finalContent });
        
    } catch (e) {
        console.error(e);
        document.getElementById(`msg-${typingId}`).innerHTML = `<div class="msg-content" style="color:var(--danger)">Error al procesar. Revisa la consola.</div>`;
        conversationHistory.pop();
    }
}

sendBtn.addEventListener('click', sendMessage);
userInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

// Init
window.onload = () => {
    loadKnowledge();
    initializeWebLLM();
};
