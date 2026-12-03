const http = require("http");
const fs = require("fs");
const pino = require("pino");

const NUMERO_BOT = process.env.NUMERO_BOT || "258871199047";
const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT).split(",").map(n => n.trim());
const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const SETUP_KEY = process.env.SETUP_KEY || "";
const PORT = process.env.PORT || 3000;

const TABELA = `𝐒𝐭𝐚𝐫𝐥𝐢𝐧𝐤 𝐂𝐨𝐦𝐞𝐫𝐜𝐢𝐚𝐥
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

const PAGAMENTO = `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
┃ 💳 ᴅᴀᴅᴏs ᴘᴀʀᴀ ᴘᴀɢᴀᴍᴇɴᴛᴏ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 🔴 ᴍ-ᴘᴇsᴀ: 841281459
┃ 🟡 ᴇ-ᴍᴏʟᴀ: 871199047
┃ 👤 ᴛɪᴛᴜʟᴀʀ: Francisco
┃
┃ ✅ ᴇɴᴠɪᴀ ᴏ ᴄᴏᴍᴘʀᴏᴠᴀᴛɪᴠᴏ
┃ ᴀᴘᴏ́s ᴏ ᴘᴀɢᴀᴍᴇɴᴛᴏ.
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ ❤️ ᴏʙʀɪɢᴀᴅᴏ ᴘᴇʟᴀ ᴄᴏɴғɪᴀɴᴄ̧ᴀ!
┃ ✍️ ᴀssɪɴᴀᴅᴏ ᴘᴏʀ:
┃ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
╰┉━─━┈─━┈━─━─━━┉⟐`;

// ---- Estado visível no navegador ----
let estado = "a iniciar";
let codigoAtual = "";
let codigoEm = 0;

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  if (u.pathname === "/codigo" && SETUP_KEY && u.searchParams.get("k") === SETUP_KEY) {
    const valido = codigoAtual && Date.now() - codigoEm < 120000;
    return res.end(`<meta http-equiv="refresh" content="5"><meta name="viewport" content="width=device-width"><body style="font:24px system-ui;text-align:center;padding:30px"><p>Estado: <b>${estado}</b></p><p>${valido ? "Código de ligação:<br><b style='font-size:44px;letter-spacing:4px'>" + codigoAtual + "</b>" : "Sem código ativo."}</p>`);
  }
  res.end("STARLINK COMERCIAL - Servidor ativo!");
}).listen(PORT, () => console.log("Servidor ativo na porta " + PORT));

const numeroJid = j => String(j || "").split("@")[0].split(":")[0].replace(/\D/g, "");
let socketAtual = null, iniciarEmCurso = false, reconexaoAgendada = false;

function extrairTexto(msg) {
  let c = msg.message;
  if (!c) return "";
  c = c.ephemeralMessage?.message || c.viewOnceMessage?.message || c.viewOnceMessageV2?.message || c;
  return (c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption || "").trim();
}

function agendar(ms) {
  if (reconexaoAgendada) return;
  reconexaoAgendada = true;
  setTimeout(() => { reconexaoAgendada = false; iniciarBot(); }, ms);
}

async function iniciarBot() {
  if (iniciarEmCurso) return;
  iniciarEmCurso = true;
  try {
    const baileys = await import("@whiskeysockets/baileys");
    const makeWASocket = baileys.default;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    let version;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch {}

    const sock = makeWASocket({
      auth: state,
      version,
      logger: pino({ level: "silent" }),
      printQRInTerminal: false,
      browser: ["Ubuntu", "Chrome", "22.04.4"],
      markOnlineOnConnect: false,
      syncFullHistory: false
    });
    socketAtual = sock;
    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async update => {
      if (socketAtual !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      // O evento "qr" indica que o socket está pronto para pedir o código
      if (qr && !state.creds.registered && Date.now() - codigoEm > 90000) {
        codigoEm = Date.now();
        try {
          const c = await sock.requestPairingCode(NUMERO_BOT);
          codigoAtual = c.match(/.{1,4}/g).join("-");
          estado = "à espera que introduzas o código";
          console.log("CÓDIGO DE LIGAÇÃO:", codigoAtual);
        } catch (e) {
          codigoEm = 0;
          console.error("Erro ao gerar código:", e.message);
        }
      }

      if (connection === "connecting") { estado = "a ligar"; console.log("A ligar ao WhatsApp..."); }

      if (connection === "open") {
        estado = "ligado ✅"; codigoAtual = "";
        console.log("✅ WHATSAPP ASSOCIADO COM SUCESSO! Bot online.");
      }

      if (connection === "close") {
        const code = lastDisconnect?.error?.output?.statusCode;
        estado = "desligado (" + code + ")";
        console.log("Ligação encerrada. Estado:", code);
        socketAtual = null;

        if (code === DisconnectReason.loggedOut) {
          console.log("Sessão terminada. A limpar para associar de novo.");
          fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          codigoEm = 0;
          return agendar(3000);
        }
        // Outra instância está ligada a este número: não reconectar em ciclo
        if (code === DisconnectReason.connectionReplaced) {
          console.log("Outra instância usa este número. Parado.");
          return;
        }
        // 515 é normal logo após introduzir o código: reconectar já
        agendar(code === DisconnectReason.restartRequired ? 1000 : 10000);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" || socketAtual !== sock) return;
      for (const msg of messages) {
        try {
          if (!msg.message) continue;
          const jid = msg.key.remoteJid;
          if (!jid || jid === "status@broadcast") continue;
          const comando = extrairTexto(msg).toLowerCase().trim();
          const cmds = ["tabela", "pagamento", ".ban", ".grupo f", ".grupo a"];
          if (!cmds.includes(comando)) continue;       // ignora o resto (incl. as respostas do próprio bot)

          if (comando === "tabela") { await sock.sendMessage(jid, { text: TABELA }); continue; }
          if (comando === "pagamento") { await sock.sendMessage(jid, { text: PAGAMENTO }); continue; }
          if (!jid.endsWith("@g.us")) continue;

          const remetente = msg.key.fromMe ? sock.user.id : (msg.key.participant || msg.participant || "");
          const meta = await sock.groupMetadata(jid);
          const part = meta.participants.find(p => numeroJid(p.id) === numeroJid(remetente) || numeroJid(p.phoneNumber) === numeroJid(remetente));
          const num = numeroJid(part?.phoneNumber || remetente);
          const ok = ADMIN_NUMEROS.includes(num) && (part?.admin === "admin" || part?.admin === "superadmin");
          if (!ok) { await sock.sendMessage(jid, { text: "⛔ Apenas o administrador autorizado pode usar este comando." }); continue; }

          if (comando === ".grupo f") { await sock.groupSettingUpdate(jid, "announcement"); await sock.sendMessage(jid, { text: "🔒 Grupo fechado. Apenas administradores podem enviar mensagens." }); continue; }
          if (comando === ".grupo a") { await sock.groupSettingUpdate(jid, "not_announcement"); await sock.sendMessage(jid, { text: "🔓 Grupo aberto. Todos os membros podem enviar mensagens." }); continue; }

          const ctx = msg.message.extendedTextMessage?.contextInfo;
          const alvo = ctx?.mentionedJid?.[0] || ctx?.participant;
          if (!alvo) { await sock.sendMessage(jid, { text: "⚠️ Responde à mensagem do membro (ou menciona-o) com .ban" }); continue; }
          const pa = meta.participants.find(p => p.id === alvo || numeroJid(p.id) === numeroJid(alvo));
          if (pa?.admin) { await sock.sendMessage(jid, { text: "⚠️ Não posso remover administradores." }); continue; }
          await sock.groupParticipantsUpdate(jid, [alvo], "remove");
          await sock.sendMessage(jid, { text: "🚫 Membro removido do grupo." });
        } catch (e) { console.error("Erro ao processar mensagem:", e.message); }
      }
    });
    console.log("Bot STARLINK iniciado.");
  } catch (e) {
    console.error("Erro ao iniciar:", e.message);
    agendar(10000);
  } finally {
    iniciarEmCurso = false;
  }
}
iniciarBot();
  
