// --- Estado y Configuración ---
const OLLAMA_URL = 'http://127.0.0.1:11434/api/chat';
const OLLAMA_GENERATE = 'http://127.0.0.1:11434/api/tags';
let isConnected = false;
let knowledgeBase = [];

// Elementos del DOM
const chatHistory = document.getElementById('chat-history');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');
const statusIndicator = document.getElementById('connection-status');
const modelSelect = document.getElementById('model-select');
const knowledgeList = document.getElementById('knowledge-list');
const sidebar = document.getElementById('sidebar');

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

// --- Chat y Ollama ---
async function checkConnection() {
    try {
        const res = await fetch(OLLAMA_GENERATE);
        if (res.ok) {
            isConnected = true;
            statusIndicator.textContent = 'Conectado';
            statusIndicator.className = 'status-indicator online';
            
            // Actualizar modelos disponibles
            const data = await res.json();
            if(data.models && data.models.length > 0) {
                modelSelect.innerHTML = '';
                data.models.forEach(m => {
                    const opt = document.createElement('option');
                    opt.value = m.name;
                    opt.textContent = m.name;
                    modelSelect.appendChild(opt);
                });
            }
        } else {
            throw new Error();
        }
    } catch (e) {
        isConnected = false;
        statusIndicator.textContent = 'Desconectado';
        statusIndicator.className = 'status-indicator offline';
    }
}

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

// Generador del System Prompt basado en el conocimiento local
function getSystemPrompt() {
    if (knowledgeBase.length === 0) return "Eres un asistente de IA útil.";
    
    let prompt = "Eres un asistente de IA experto. Tienes el siguiente conocimiento y reglas que DEBES seguir:\n\n";
    knowledgeBase.forEach(k => {
        prompt += `- ${k.title}: ${k.content}\n`;
    });
    return prompt;
}

let conversationHistory = [];

async function sendMessage() {
    const text = userInput.value.trim();
    if (!text) return;
    
    if (!isConnected) {
        alert("Ollama no está conectado. Asegúrate de que esté corriendo en el puerto 11434 y revisa los CORS.");
        return;
    }

    userInput.value = '';
    appendMessage('user', text);
    
    // Configurar mensajes
    const sysPrompt = getSystemPrompt();
    const messages = [
        { role: 'system', content: sysPrompt },
        ...conversationHistory,
        { role: 'user', content: text }
    ];

    conversationHistory.push({ role: 'user', content: text });
    
    // UI feedback
    const typingId = Date.now();
    const div = document.createElement('div');
    div.className = `message ai-msg`;
    div.id = `msg-${typingId}`;
    div.innerHTML = `<div class="msg-content">Escribiendo...</div>`;
    chatHistory.appendChild(div);
    chatHistory.scrollTop = chatHistory.scrollHeight;

    try {
        const response = await fetch(OLLAMA_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: modelSelect.value,
                messages: messages,
                stream: false
            })
        });

        if (!response.ok) throw new Error('Error en la API');
        
        const data = await response.json();
        const reply = data.message.content;
        
        document.getElementById(`msg-${typingId}`).innerHTML = `<div class="msg-content">${reply.replace(/\n/g, '<br>')}</div>`;
        conversationHistory.push({ role: 'assistant', content: reply });
        
    } catch (e) {
        console.error(e);
        document.getElementById(`msg-${typingId}`).innerHTML = `<div class="msg-content" style="color:var(--danger)">Error al conectar con Ollama. ¿Problemas de CORS?</div>`;
        conversationHistory.pop(); // Remove user msg from history on fail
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
    checkConnection();
    // Re-check connection every 10s
    setInterval(checkConnection, 10000);
};
