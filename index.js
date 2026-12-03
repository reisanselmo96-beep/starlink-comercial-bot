const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require("@whiskeysockets/baileys");

const pino = require("pino");

const NUMERO_BOT = "258871199047";

// Números dos administradores autorizados.
// Acrescentaremos os restantes quando configurarmos o bot.
const ADMINISTRADORES = ["258871199047"];

async function iniciarBot() {
  const { state, saveCreds } = await useMultiFileAuthState("./auth_info");

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === "connecting") {
      console.log("A ligar ao WhatsApp...");
    }

    if (connection === "open") {
      console.log("STARLINK COMERCIAL ligado!");
    }

    if (connection === "close") {
      const motivo = lastDisconnect?.error?.output?.statusCode;

      if (motivo !== DisconnectReason.loggedOut) {
        console.log("A tentar ligar novamente...");
        iniciarBot();
      } else {
        console.log("Sessão terminada. É necessário ligar novamente.");
      }
    }
  });

  // Código de ligação para o WhatsApp
  if (!state.creds.registered) {
    setTimeout(async () => {
      try {
        const codigo = await sock.requestPairingCode(NUMERO_BOT);
        console.log("CÓDIGO DE LIGAÇÃO:", codigo);
      } catch (erro) {
        console.log("Erro ao gerar código de ligação:", erro.message);
      }
    }, 5000);
  }

  sock.ev.on("messages.upsert", async ({ messages }) => {
    const msg = messages[0];

    if (!msg.message || msg.key.fromMe) return;

    const chat = msg.key.remoteJid;
    const texto =
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      "";

    const comando = texto.trim().toLowerCase();

    const remetente = msg.key.participant || chat;
    const numero = remetente.split("@")[0];

    const grupo = chat.endsWith("@g.us");

    async function responder(mensagem) {
      await sock.sendMessage(chat, { text: mensagem });
    }

    // TABELA
    if (comando === "tabela") {
      await responder(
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
      );
      return;
    }

    // PAGAMENTO
    if (comando === "pagamento") {
      await responder(
        "💳 FORMAS DE PAGAMENTO\n\n" +
        "M-Pesa e E-Mola.\n\n" +
        "Solicita os dados de pagamento ao administrador.\n\n" +
        "⭐ STARLINK COMERCIAL"
      );
      return;
    }

    if (!grupo) return;

    // Verificar administradores do grupo
    const metadata = await sock.groupMetadata(chat);
    const participante = metadata.participants.find(
      p => p.id === remetente
    );

    const adminGrupo =
      participante?.admin === "admin" ||
      participante?.admin === "superadmin";

    const adminAutorizado =
      ADMINISTRADORES.includes(numero) && adminGrupo;

    if (!adminAutorizado) return;

    // BANIR MEMBRO
    if (comando === ".ban") {
      const mencionado =
        msg.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
        msg.message.extendedTextMessage?.contextInfo?.participant;

      if (!mencionado) {
        await responder("⚠️ Marca ou responde à mensagem do membro que queres remover.");
        return;
      }

      await sock.groupParticipantsUpdate(chat, [mencionado], "remove");
      await responder("✅ Membro removido do grupo.");
      return;
    }

    // FECHAR GRUPO
    if (comando === ".grupo f") {
      await sock.groupSettingUpdate(chat, "announcement");
      await responder("🔒 Grupo fechado. Apenas administradores podem enviar mensagens.");
      return;
    }

    // ABRIR GRUPO
    if (comando === ".grupo a") {
      await sock.groupSettingUpdate(chat, "not_announcement");
      await responder("🔓 Grupo aberto. Todos podem enviar mensagens.");
      return;
    }
  });
}

iniciarBot().catch(console.error);
