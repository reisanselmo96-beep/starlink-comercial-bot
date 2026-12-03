
const http = require("http");
const fs = require("fs");
const pino = require("pino");

const NUMERO_BOT = process.env.NUMERO_BOT || "258871199047";
const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT)
  .split(",")
  .map(n => n.replace(/\D/g, ""));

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

// Preços dos pacotes
const PRECOS = {
  370: 10,
  570: 15,
  750: 20,
  1024: 25,
  1150: 30,
  1300: 35,
  1600: 40,
  1800: 45,
  2048: 50,
  2150: 55,
  2350: 60,
  2580: 65,
  2780: 70
};

// Comprovativos recebidos durante esta execução
const comprovativos = new Map();
const referenciasRecebidas = new Set();

let estado = "a iniciar";
let codigoAtual = "";
let codigoEm = 0;

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");

  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8"
  });

  if (
    u.pathname === "/codigo" &&
    SETUP_KEY &&
    u.searchParams.get("k") === SETUP_KEY
  ) {
    const valido = codigoAtual && Date.now() - codigoEm < 120000;

    return res.end(`
      <meta http-equiv="refresh" content="5">
      <meta name="viewport" content="width=device-width">
      <body style="font:24px system-ui;text-align:center;padding:30px">
      <p>Estado: <b>${estado}</b></p>
      <p>${valido
        ? "Código de ligação:<br><b style='font-size:44px'>" + codigoAtual + "</b>"
        : "Sem código ativo."}</p>
    `);
  }

  res.end("STARLINK COMERCIAL - Servidor ativo!");
}).listen(PORT, () => {
  console.log("Servidor ativo na porta " + PORT);
});

const numeroJid = j =>
  String(j || "").split("@")[0].split(":")[0].replace(/\D/g, "");

let socketAtual = null;
let iniciarEmCurso = false;
let reconexaoAgendada = false;

function mensagemLimpa(msg) {
  let c = msg.message;
  if (!c) return {};

  while (
    c.ephemeralMessage?.message ||
    c.viewOnceMessage?.message ||
    c.viewOnceMessageV2?.message
  ) {
    c =
      c.ephemeralMessage?.message ||
      c.viewOnceMessage?.message ||
      c.viewOnceMessageV2?.message;
  }

  return c;
}

function extrairTexto(msg) {
  const c = mensagemLimpa(msg);

  return (
    c.conversation ||
    c.extendedTextMessage?.text ||
    c.imageMessage?.caption ||
    c.videoMessage?.caption ||
    ""
  ).trim();
}

function contextoMensagem(msg) {
  const c = mensagemLimpa(msg);

  return (
    c.extendedTextMessage?.contextInfo ||
    c.imageMessage?.contextInfo ||
    c.videoMessage?.contextInfo ||
    {}
  );
}

function agendar(ms) {
  if (reconexaoAgendada) return;

  reconexaoAgendada = true;

  setTimeout(() => {
    reconexaoAgendada = false;
    iniciarBot();
  }, ms);
}

async function verificarAdministrador(sock, jid, msg) {
  if (!jid.endsWith("@g.us")) return false;

  const remetente = msg.key.fromMe
    ? sock.user.id
    : (msg.key.participant || msg.participant || "");

  const meta = await sock.groupMetadata(jid);

  const participante = meta.participants.find(p =>
    numeroJid(p.id) === numeroJid(remetente) ||
    numeroJid(p.phoneNumber) === numeroJid(remetente)
  );

  const numero = numeroJid(
    participante?.phoneNumber || remetente
  );

  const autorizado = ADMIN_NUMEROS.includes(numero);

  const adminGrupo =
    participante?.admin === "admin" ||
    participante?.admin === "superadmin";

  return autorizado && adminGrupo;
}

function extrairComprovativo(texto) {
  const t = texto.replace(/\s+/g, " ").trim();

  const referencia = t.match(/Confirmado\s+([A-Z0-9]+)\./i);
  const valor = t.match(/Transferiste\s+([\d.,]+)\s*MT/i);
  const destino = t.match(/para\s+(\d{9,15})\s*-\s*(.+?)\s+ao[s]?\s/i);

  if (!referencia || !valor || !destino) return null;

  return {
    referencia: referencia[1].toUpperCase(),
    valor: Number(valor[1].replace(",", ".")),
    numeroDestino: destino[1],
    nomeDestino: destino[2].trim()
  };
}

function formatarPacote(valor) {
  if (valor >= 1024) {
    const gb = valor / 1024;
    return Number.isInteger(gb) ? gb + "GB" : gb.toFixed(2) + "GB";
  }

  return valor + "MB";
}

async function processarMensagem(sock, msg) {
  if (!msg.message) return;

  const jid = msg.key.remoteJid;

  if (!jid || jid === "status@broadcast") return;

  const texto = extrairTexto(msg);
  const comando = texto.toLowerCase().trim();

  if (!texto) return;

  // Comandos públicos
  if (comando === "tabela") {
    await sock.sendMessage(jid, { text: TABELA });
    return;
  }

  if (comando === "pagamento") {
    await sock.sendMessage(jid, { text: PAGAMENTO });
    return;
  }

  // Comandos administrativos
  const comandoAdmin =
    comando === ".ban" ||
    comando === ".grupo f" ||
    comando === ".grupo a" ||
    /^\.comprar\s+\d+(?:[.,]\d+)?\s*(?:gb|mb)$/i.test(texto);

  if (comandoAdmin) {
    const autorizado = await verificarAdministrador(sock, jid, msg);

    if (!autorizado) {
      await sock.sendMessage(jid, {
        text: "⛔ Apenas o administrador autorizado pode usar este comando."
      });
      return;
    }

    if (comando === ".grupo f") {
      await sock.groupSettingUpdate(jid, "announcement");
      await sock.sendMessage(jid, {
        text: "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
      });
      return;
    }

    if (comando === ".grupo a") {
      await sock.groupSettingUpdate(jid, "not_announcement");
      await sock.sendMessage(jid, {
        text: "🔓 Grupo aberto. Todos os membros podem enviar mensagens."
      });
      return;
    }

    if (comando === ".ban") {
      const ctx = contextoMensagem(msg);
      const alvo = ctx.mentionedJid?.[0] || ctx.participant;

      if (!alvo) {
        await sock.sendMessage(jid, {
          text: "⚠️ Responde à mensagem do membro com .ban"
        });
        return;
      }

      const meta = await sock.groupMetadata(jid);
      const participante = meta.participants.find(p =>
        p.id === alvo || numeroJid(p.id) === numeroJid(alvo)
      );

      if (participante?.admin) {
        await sock.sendMessage(jid, {
          text: "⚠️ Não posso remover administradores."
        });
        return;
      }

      await sock.groupParticipantsUpdate(jid, [alvo], "remove");

      await sock.sendMessage(jid, {
        text: "🚫 Membro removido do grupo."
      });
      return;
    }

    // Compra manual pelo administrador
    if (/^\.comprar\s+/i.test(texto)) {
      const ctx = contextoMensagem(msg);
      const idComprovativo = ctx.stanzaId;

      if (!idComprovativo) {
        await sock.sendMessage(jid, {
          text: "⚠️ Responde diretamente à mensagem do comprovativo com .comprar 2gb."
        });
        return;
      }

      const chave = jid + ":" + idComprovativo;
      const comprovativo = comprovativos.get(chave);

      if (!comprovativo) {
        await sock.sendMessage(jid, {
          text: "❌ Não encontrei esse comprovativo. Envia novamente ou verifica se o bot recebeu a mensagem nesta sessão."
        });
        return;
      }

      if (comprovativo.confirmado) {
        await sock.sendMessage(jid, {
          text: "⚠️ Este comprovativo já foi utilizado numa compra."
        });
        return;
      }

      const pacoteMatch = texto.match(
        /^\.comprar\s+(\d+(?:[.,]\d+)?)\s*(gb|mb)$/i
      );

      const quantidade = Number(pacoteMatch[1].replace(",", "."));
      const unidade = pacoteMatch[2].toLowerCase();

      const mb = unidade === "gb"
        ? Math.round(quantidade * 1024)
        : Math.round(quantidade);

      const preco = PRECOS[mb];

      comprovativo.confirmado = true;

      const clienteNumero = numeroJid(comprovativo.clienteJid);
      const clienteNome = comprovativo.clienteNome || "Cliente";

      const mensagem = `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
┃ ✅ ᴄᴏᴍᴘʀᴀ ᴄᴏɴғɪʀᴍᴀᴅᴀ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 👤 ᴄʟɪᴇɴᴛᴇ: @${clienteNumero}
┃ 📦 ᴘᴀᴄᴏᴛᴇ: ${formatarPacote(mb)}
┃ 💵 ᴠᴀʟᴏʀ: ${preco ? preco + "MT" : "A confirmar"}
┃ 🔑 ʀᴇғᴇʀᴇ̂ɴᴄɪᴀ: ${comprovativo.referencia}
╰┉━─━┈─━┈━─━─━━┉⟐

❤️ Obrigado pela preferência!
✍️ STARLINK COMERCIAL`;

      await sock.sendMessage(jid, {
        text: mensagem,
        mentions: [comprovativo.clienteJid]
      });

      return;
    }
  }

  // Reconhecimento automático de comprovativos M-Pesa
  if (/^\s*Confirmado\s+/i.test(texto)) {
    const dados = extrairComprovativo(texto);

    if (!dados) {
      await sock.sendMessage(jid, {
        text: "⚠️ Recebi o texto, mas não consegui identificar todos os dados do comprovativo. Verifica se enviaste o texto completo."
      });
      return;
    }

    if (referenciasRecebidas.has(dados.referencia)) {
      await sock.sendMessage(jid, {
        text: "⚠️ Este comprovativo já foi recebido anteriormente. Aguarda a verificação do administrador."
      });
      return;
    }

    const clienteJid = msg.key.participant || jid;
    const chave = jid + ":" + msg.key.id;

    comprovativos.set(chave, {
      ...dados,
      clienteJid,
      clienteNome: msg.pushName || "Cliente",
      confirmado: false
    });

    referenciasRecebidas.add(dados.referencia);

    const hora = new Date().toLocaleString("pt-PT", {
      timeZone: "Africa/Maputo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });

    const resposta = `✅ *Comprovativo detectado com sucesso* 🇲🇿

🔑 *Chave:* \`${dados.referencia}\`
🗂️ *Valor:* ${dados.valor.toFixed(2)} MT
🔖 *Nome do destinatário:* ${dados.nomeDestino}
☎️ *Destinatário:* ${dados.numeroDestino}
⏰ *Recebido em:* ${hora}

🙏🏽 Obrigado por enviar o comprovativo.

⏳ O pagamento está pendente de verificação pelo administrador.`;

    await sock.sendMessage(jid, {
      text: resposta
    }, {
      quoted: msg
    });

    console.log("Comprovativo recebido:", dados.referencia);
    return;
  }
}

async function iniciarBot() {
  if (iniciarEmCurso) return;

  iniciarEmCurso = true;

  try {
    const baileys = await import("@whiskeysockets/baileys");

    const makeWASocket = baileys.default;

    const {
      useMultiFileAuthState,
      DisconnectReason,
      fetchLatestBaileysVersion
    } = baileys;

    const { state, saveCreds } =
      await useMultiFileAuthState(AUTH_DIR);

    let version;

    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch {}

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

      if (
        qr &&
        !state.creds.registered &&
        Date.now() - codigoEm > 90000
      ) {
        codigoEm = Date.now();

        try {
          const c = await sock.requestPairingCode(NUMERO_BOT);
          codigoAtual = c.match(/.{1,4}/g).join("-");
          estado = "à espera que introduzas o código";
          console.log("Novo código de ligação disponível.");
        } catch (e) {
          codigoEm = 0;
          console.error("Erro ao gerar código:", e.message);
        }
      }

      if (connection === "connecting") {
        estado = "a ligar";
        console.log("A ligar ao WhatsApp...");
      }

      if (connection === "open") {
        estado = "ligado";
        codigoAtual = "";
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

        if (code === DisconnectReason.connectionReplaced) {
          console.log("Outra instância usa este número. Parado.");
          return;
        }

        agendar(
          code === DisconnectReason.restartRequired ? 1000 : 10000
        );
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" || socketAtual !== sock) return;

      for (const msg of messages) {
        try {
          await processarMensagem(sock, msg);
        } catch (e) {
          console.error("Erro ao processar mensagem:", e.message);
        }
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
        
