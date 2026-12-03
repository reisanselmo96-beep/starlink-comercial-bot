const http = require("http");
const pino = require("pino");

const NUMERO_BOT = "258871199047";
const ADMINISTRADORES = ["258871199047"];

const PORT = process.env.PORT || 3000;

const servidor = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("STARLINK COMERCIAL - Bot ativo!");
});

servidor.listen(PORT, () => {
  console.log("Servidor STARLINK ativo na porta " + PORT);
});

async function iniciarBot() {
  const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason
  } = await import("@whiskeysockets/baileys");

  const { state, saveCreds } =
    await useMultiFileAuthState("./auth_info");

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    browser: ["STARLINK COMERCIAL", "Chrome", "1.0.0"]
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === "open") {
      console.log("STARLINK COMERCIAL ligado ao WhatsApp!");
    }

    if (connection === "close") {
      const motivo =
        lastDisconnect?.error?.output?.statusCode;

      if (motivo !== DisconnectReason.loggedOut) {
        console.log("Ligação interrompida. A tentar novamente...");
        setTimeout(iniciarBot, 5000);
      } else {
        console.log("Sessão terminada. É necessário ligar novamente.");
      }
    }
  });

  if (!state.creds.registered) {
    setTimeout(async () => {
      try {
        const codigo =
          await sock.requestPairingCode(NUMERO_BOT);

        console.log("CÓDIGO DE LIGAÇÃO:", codigo);
      } catch (erro) {
        console.log("Erro ao gerar código:", erro.message);
      }
    }, 8000);
  }

  sock.ev.on("messages.upsert", async ({ messages }) => {
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const chat = msg.key.remoteJid;
      if (!chat) continue;

      const texto =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        "";

      const comando = texto.trim().toLowerCase();

      if (comando === "tabela") {
        await sock.sendMessage(chat, {
          text:
            "⭐ STARLINK COMERCIAL ⭐\n\n" +
            "📋 TABELA DE PREÇOS\n\n" +
            "10 MT — 370 MB\n" +
            "15 MT — 570 MB\n" +
            "20 MT — 750 MB\n" +
            "25 MT — 1024 MB\n" +
            "30 MT — 1150 MB\n" +
            "35 MT — 1300 MB\n" +
            "40 MT — 1600 MB\n" +
            "45 MT — 1800 MB\n" +
            "50 MT — 2048 MB\n" +
            "55 MT — 2150 MB\n" +
            "60 MT — 2350 MB\n" +
            "65 MT — 2580 MB\n" +
            "70 MT — 2780 MB\n\n" +
            "⭐ STARLINK COMERCIAL"
        });
        continue;
      }

      if (comando === "pagamento") {
        await sock.sendMessage(chat, {
          text:
            "💳 FORMAS DE PAGAMENTO\n\n" +
            "M-Pesa e E-Mola.\n" +
            "Solicita os dados de pagamento ao administrador.\n\n" +
            "⭐ STARLINK COMERCIAL"
        });
        continue;
      }

      if (!chat.endsWith("@g.us")) continue;

      if (
        ![".ban", ".grupo f", ".grupo a"].includes(comando)
      ) continue;

      const remetente =
        msg.key.participant ||
        msg.key.participantAlt;

      if (!remetente) continue;

      const numero = remetente.split("@")[0];

      const metadata = await sock.groupMetadata(chat);

      const participante = metadata.participants.find(
        p => p.id === remetente ||
             p.lid === remetente
      );

      const adminGrupo =
        participante?.admin === "admin" ||
        participante?.admin === "superadmin";

      if (
        !ADMINISTRADORES.includes(numero) ||
        !adminGrupo
      ) {
        continue;
      }

      if (comando === ".ban") {
        const contexto =
          msg.message.extendedTextMessage?.contextInfo;

        const mencionado =
          contexto?.mentionedJid?.[0] ||
          contexto?.participant;

        if (!mencionado) {
          await sock.sendMessage(chat, {
            text: "⚠️ Marca ou responde à mensagem do membro."
          });
          continue;
        }

        await sock.groupParticipantsUpdate(
          chat,
          [mencionado],
          "remove"
        );

        await sock.sendMessage(chat, {
          text: "✅ Membro removido do grupo."
        });
      }

      if (comando === ".grupo f") {
        await sock.groupSettingUpdate(chat, "announcement");

        await sock.sendMessage(chat, {
          text: "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
        });
      }

      if (comando === ".grupo a") {
        await sock.groupSettingUpdate(chat, "not_announcement");

        await sock.sendMessage(chat, {
          text: "🔓 Grupo aberto. Todos podem enviar mensagens."
        });
      }
    }
  });
}

iniciarBot().catch(erro => {
  console.error("Erro ao iniciar o bot:", erro);
});
