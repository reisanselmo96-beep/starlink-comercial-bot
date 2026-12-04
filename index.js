
const http = require("http");
const fs = require("fs");
const pino = require("pino");

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");

// =====================================
// CONFIGURAÇÕES
// =====================================

const NUMERO_BOT = (process.env.NUMERO_BOT || "258871199047").replace(/\D/g, "");

const ADMIN_NUMEROS = (
  process.env.ADMIN_NUMEROS || NUMERO_BOT
)
  .split(",")
  .map(n => n.replace(/\D/g, ""))
  .filter(Boolean);

const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const SETUP_KEY = process.env.SETUP_KEY || "";
const PORT = Number(process.env.PORT || 3000);

// =====================================
// TABELA DE PREÇOS
// =====================================

const TABELA = `𝐒𝐭𝐚𝐫𝐥𝐢𝐧𝐤 𝐂𝐨𝐦𝐦𝐞𝐫𝐜𝐢𝐚𝐥
╭━━━ Internet ━━━╮
┃
┃ ━━━ DIÁRIO • 24H ━━━
┃ 💰 10MT → 370MB
┃ 💰 15MT → 570MB
┃ 💰 20MT → 750MB
┃ 💰 25MT → 1GB
┃ 💰 30MT → 1150MB
┃ 💰 35MT → 1300MB
┃ 💰 40MT → 1600MB
┃ 💰 45MT → 1800MB
┃ 💰 50MT → 2GB
┃ 💰 55MT → 2150MB
┃ 💰 60MT → 2350MB
┃ 💰 65MT → 2580MB
┃ 💰 70MT → 2780MB
┃
┃ ⚡ ATIVA NA HORA
┃ 📞 871199047
╰━━━━━━━━━━━━━━━╯`;

// =====================================
// DADOS DE PAGAMENTO
// =====================================

const PAGAMENTO = `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐌𝐄𝐑𝐂𝐈𝐀𝐋
┃ 💳 ᴅᴀᴅᴏs ᴘᴀʀᴀ ᴘᴀɢᴀᴍᴇɴᴛᴏ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 🔴 ᴍ-ᴘᴇsᴀ: 841281459
┃ 👤 ᴛɪᴛᴜʟᴀʀ: Linda
┃
┃ 🟡 ᴇ-ᴍᴏʟᴀ: 871199047
┃ 👤 ᴛɪᴛᴜʟᴀʀ: Francisco
┃
┃ ✅ ᴇɴᴠɪᴀ ᴏ ᴄᴏᴍᴘʀᴏᴠᴀᴛɪᴠᴏ
┃ ᴀᴘᴏ́s ᴏ ᴘᴀɢᴀᴍᴇɴᴛᴏ.
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ ❤️ ᴏʙʀɪɢᴀᴅᴏ ᴘᴇʟᴀ ᴄᴏɴғɪᴀɴᴄ̧ᴀ!
┃ ✍️ ᴀssɪɴᴀᴅᴏ ᴘᴏʀ:
┃ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐌𝐄𝐑𝐂𝐈𝐀𝐋
╰┉━─━┈─━┈━─━─━━┉⟐`;

// =====================================
// ESTADO DO BOT
// =====================================

let estado = "A iniciar";
let codigo = "";
let codigoEm = 0;

function escaparHTML(valor) {
  return String(valor).replace(/[&<>"']/g, caractere => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[caractere]);
}

// =====================================
// SERVIDOR WEB PARA RENDER
// =====================================

http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");

  if (u.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end("OK");
  }

  if (
    u.pathname === "/codigo" &&
    SETUP_KEY &&
    u.searchParams.get("k") === SETUP_KEY
  ) {
    const ativo = codigo && Date.now() - codigoEm < 180000;

    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8"
    });

    return res.end(`
      <!DOCTYPE html>
      <html lang="pt">
      <head>
        <meta charset="UTF-8">
        <meta http-equiv="refresh" content="4">
        <meta name="viewport" content="width=device-width">
        <title>STARLINK COMERCIAL</title>
      </head>
      <body style="font:22px system-ui;text-align:center;padding:24px">
        <h2>STARLINK COMERCIAL</h2>
        <p>Número: <b>${escaparHTML(NUMERO_BOT)}</b></p>
        <p>Estado: <b>${escaparHTML(estado)}</b></p>
        <p>
          ${
            ativo
              ? "Código:<br><b style='font-size:46px;letter-spacing:3px'>" +
                escaparHTML(codigo) +
                "</b>"
              : "Sem código ativo."
          }
        </p>
      </body>
      </html>
    `);
  }

  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("STARLINK COMERCIAL - BOT ONLINE");

}).listen(PORT, "0.0.0.0", () => {
  console.log("Servidor ativo na porta " + PORT);
});

// =====================================
// FUNÇÕES AUXILIARES
// =====================================

const num = j =>
  String(j || "")
    .split("@")[0]
    .split(":")[0]
    .replace(/\D/g, "");

function texto(m) {
  if (!m) return "";

  if (m.ephemeralMessage?.message) {
    return texto(m.ephemeralMessage.message);
  }

  if (m.viewOnceMessage?.message) {
    return texto(m.viewOnceMessage.message);
  }

  if (m.viewOnceMessageV2?.message) {
    return texto(m.viewOnceMessageV2.message);
  }

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ""
  ).trim();
}

// =====================================
// VERIFICAÇÃO DE ADMINISTRADOR
// =====================================

async function ehAdminGrupo(sock, grupo, numero) {
  const meta = await sock.groupMetadata(grupo);

  const participante = meta.participants.find(p =>
    num(p.id) === num(numero) ||
    num(p.phoneNumber) === num(numero)
  );

  return Boolean(
    participante &&
    (participante.admin === "admin" ||
     participante.admin === "superadmin")
  );
}

// =====================================
// PROCESSAR MENSAGENS
// =====================================

async function processar(sock, msg) {
  const grupo = msg.key.remoteJid;

  if (
    !grupo ||
    grupo === "status@broadcast" ||
    !msg.message
  ) return;

  const original = texto(msg.message);
  const cmd = original.toLowerCase().trim();

  const say = mensagem =>
    sock.sendMessage(grupo, { text: mensagem });

  // COMANDOS PÚBLICOS

  if (cmd === "tabela") {
    await say(TABELA);
    return;
  }

  if (cmd === "pagamento") {
    await say(PAGAMENTO);
    return;
  }

  // COMANDOS ADMINISTRATIVOS SÓ EM GRUPOS

  if (!grupo.endsWith("@g.us")) return;

  if (![".ban", ".grupo f", ".grupo a"].includes(cmd)) {
    return;
  }

  const autor = msg.key.fromMe
    ? NUMERO_BOT
    : num(msg.key.participant);

  if (!ADMIN_NUMEROS.includes(autor)) return;

  const adminAutorizado = await ehAdminGrupo(
    sock,
    grupo,
    autor
  );

  if (!adminAutorizado) return;

  // FECHAR GRUPO

  if (cmd === ".grupo f") {
    await sock.groupSettingUpdate(
      grupo,
      "announcement"
    );

    await say(
      "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
    );

    return;
  }

  // ABRIR GRUPO

  if (cmd === ".grupo a") {
    await sock.groupSettingUpdate(
      grupo,
      "not_announcement"
    );

    await say(
      "🔓 Grupo aberto. Todos podem enviar mensagens."
    );

    return;
  }

  // REMOVER MEMBRO

  if (cmd === ".ban") {
    const contexto =
      msg.message.extendedTextMessage?.contextInfo || {};

    const alvo =
      contexto.mentionedJid?.[0] ||
      contexto.participant;

    if (!alvo) {
      await say(
        "⚠️ Responde à mensagem do membro com .ban"
      );
      return;
    }

    if (await ehAdminGrupo(sock, grupo, num(alvo))) {
      await say(
        "⚠️ Não posso remover administradores."
      );
      return;
    }

    await sock.groupParticipantsUpdate(
      grupo,
      [alvo],
      "remove"
    );

    await say("✅ Membro removido do grupo.");
  }
}

// =====================================
// LIGAÇÃO AO WHATSAPP
// =====================================

let atual = null;
let agendado = false;
let parouPorLogout = false;

function reiniciar(ms) {
  if (agendado || parouPorLogout) return;

  agendado = true;

  setTimeout(() => {
    agendado = false;

    iniciar().catch(erro => {
      console.error("Erro ao iniciar:", erro.message);
      reiniciar(10000);
    });

  }, ms);
}

// =====================================
// INICIAR BOT
// =====================================

async function iniciar() {
  const { state, saveCreds } =
    await useMultiFileAuthState(AUTH_DIR);

  let version;

  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch (erro) {
    console.log("Não foi possível consultar a versão mais recente.");
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: ["Ubuntu", "Chrome", "22.04.4"],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  atual = sock;

  let pediuCodigo = false;

  sock.ev.on("creds.update", saveCreds);

  // =====================================
  // ESTADO DA LIGAÇÃO
  // =====================================

  sock.ev.on("connection.update", async update => {
    if (atual !== sock) return;

    const {
      connection,
      lastDisconnect,
      qr
    } = update;

    // PEDIR CÓDIGO DE ASSOCIAÇÃO

    if (
      qr &&
      !state.creds.registered &&
      !pediuCodigo
    ) {
      pediuCodigo = true;

      try {
        const recebido =
          await sock.requestPairingCode(NUMERO_BOT);

        const limpo = String(recebido)
          .replace(/[^A-Z0-9]/gi, "");

        codigo =
          limpo.match(/.{1,4}/g)?.join("-") || limpo;

        codigoEm = Date.now();
        estado = "Escreve o código no WhatsApp";

        console.log("CÓDIGO DE LIGAÇÃO:", codigo);

      } catch (erro) {
        console.error(
          "Erro ao pedir código:",
          erro.message
        );

        pediuCodigo = false;
      }
    }

    if (connection === "connecting") {
      estado = "A ligar ao WhatsApp...";
    }

    if (connection === "open") {
      estado = "Ligado ✅";
      codigo = "";

      console.log("✅ WHATSAPP LIGADO. BOT ONLINE.");
    }

    if (connection === "close") {
      const motivo =
        lastDisconnect?.error?.output?.statusCode;

      estado = "Desligado (" + motivo + ")";

      console.log("Ligação encerrada:", motivo);

      atual = null;

      if (motivo === DisconnectReason.loggedOut) {
        console.log(
          "Sessão terminada. Não apaguei os dados de autenticação."
        );

        parouPorLogout = true;
        return;
      }

      if (
        motivo === DisconnectReason.connectionReplaced
      ) {
        console.log(
          "Outra instância está a usar este número."
        );

        return;
      }

      reiniciar(
        motivo === DisconnectReason.restartRequired
          ? 1000
          : 8000
      );
    }
  });

  // =====================================
  // RECEBER MENSAGENS
  // =====================================

  sock.ev.on(
    "messages.upsert",
    async ({ messages, type }) => {
      if (type !== "notify" || atual !== sock) return;

      for (const mensagem of messages) {
        try {
          await processar(sock, mensagem);
        } catch (erro) {
          console.error(
            "Erro ao processar mensagem:",
            erro.message
          );
        }
      }
    }
  );
}

// =====================================
// EXECUTAR
// =====================================

iniciar().catch(erro => {
  console.error("Erro inicial:", erro.message);
  reiniciar(10000);
});
