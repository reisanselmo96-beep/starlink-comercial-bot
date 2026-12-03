
const http = require("http");
const pino = require("pino");

const NUMERO_BOT = "258871199047";
const ADMIN_NUMEROS = ["258871199047"];

const PORT = process.env.PORT || 3000;

const PRECOS = [
  [10, 370], [15, 570], [20, 750],
  [25, 1024], [30, 1150], [35, 1300],
  [40, 1600], [45, 1800], [50, 2048],
  [55, 2150], [60, 2350], [65, 2580],
  [70, 2780]
];

const httpServer = http.createServer((req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/plain; charset=utf-8"
  });
  res.end("STARLINK COMERCIAL - Servidor ativo!");
});

httpServer.listen(PORT, () => {
  console.log("Servidor STARLINK ativo na porta " + PORT);
});

const esperar = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

let socketAtual = null;
let iniciarEmCurso = false;
let reconexaoAgendada = false;

function numeroJid(jid) {
  return String(jid || "")
    .split("@")[0]
    .split(":")[0]
    .replace(/\D/g, "");
}

function criarTabela() {
  let mensagem = "*🌐 STARLINK COMERCIAL*\n";
  mensagem += "*📋 TABELA DE PREÇOS*\n\n";

  for (const [valor, mb] of PRECOS) {
    mensagem += `💰 ${valor} MT = ${mb} MB\n`;
  }

  mensagem += "\n📲 Escolha o pacote desejado.";
  mensagem += "\n⭐ STARLINK COMERCIAL";

  return mensagem;
}

function criarPagamento() {
  return (
    "*💳 PAGAMENTOS - STARLINK COMERCIAL*\n\n" +
    "*M-Pesa:*\n" +
    "Número: 841281459\n" +
    "Nome: Linda\n\n" +
    "*E-Mola:*\n" +
    "Número: 871199047\n" +
    "Nome: Francisco\n\n" +
    "📌 Depois de pagar, envie o comprovativo e o número de destino.\n" +
    "⚠️ O pagamento será confirmado após verificação do administrador.\n\n" +
    "_Assinado por STARLINK COMERCIAL_"
  );
}

function extrairTexto(msg) {
  let conteudo = msg.message;
  if (!conteudo) return "";

  conteudo =
    conteudo.ephemeralMessage?.message ||
    conteudo.viewOnceMessage?.message ||
    conteudo.viewOnceMessageV2?.message ||
    conteudo;

  return (
    conteudo.conversation ||
    conteudo.extendedTextMessage?.text ||
    conteudo.imageMessage?.caption ||
    conteudo.videoMessage?.caption ||
    ""
  ).trim();
}

async function iniciarBot() {
  if (iniciarEmCurso) return;

  iniciarEmCurso = true;

  try {
    const baileys = await import("@whiskeysockets/baileys");

    const makeWASocket = baileys.default;
    const {
      useMultiFileAuthState,
      DisconnectReason
    } = baileys;

    const { state, saveCreds } =
      await useMultiFileAuthState("./auth_info");

    const sock = makeWASocket({
      auth: state,
      logger: pino({ level: "silent" }),
      printQRInTerminal: false,
      browser: ["STARLINK COMERCIAL", "Chrome", "1.0.0"],
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    socketAtual = sock;

    let codigoSolicitado = false;

    sock.ev.on("creds.update", saveCreds);

    // Gerar código de associação
    if (!state.creds.registered) {
      setTimeout(async () => {
        try {
          if (socketAtual !== sock) return;
          if (state.creds.registered) return;
          if (codigoSolicitado) return;

          codigoSolicitado = true;

          console.log("A preparar associação do WhatsApp...");

          const codigo =
            await sock.requestPairingCode(NUMERO_BOT);

          console.log("--------------------------------");
          console.log("CÓDIGO DE LIGAÇÃO:", codigo);
          console.log("Introduza-o imediatamente no WhatsApp.");
          console.log("--------------------------------");

        } catch (erro) {
          codigoSolicitado = false;
          console.error(
            "Erro ao gerar código:",
            erro.message
          );
        }
      }, 5000);
    }

    sock.ev.on("connection.update", async update => {
      const { connection, lastDisconnect } = update;

      if (connection === "connecting") {
        console.log("A ligar ao WhatsApp...");
      }

      if (connection === "open") {
        console.log("✅ WHATSAPP ASSOCIADO COM SUCESSO!");
        console.log("🤖 STARLINK COMERCIAL está online.");
      }

      if (connection === "close") {
        const estado =
          lastDisconnect?.error?.output?.statusCode;

        console.log("Ligação encerrada. Estado:", estado);

        socketAtual = null;

        if (estado === DisconnectReason.loggedOut) {
          console.log(
            "Sessão terminada. É necessário associar novamente."
          );
          return;
        }

        if (!reconexaoAgendada) {
          reconexaoAgendada = true;

          console.log("Nova tentativa em 10 segundos...");

          setTimeout(() => {
            reconexaoAgendada = false;
            iniciarBot();
          }, 10000);
        }
      }
    });

    // Receber mensagens
    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return;

      for (const msg of messages) {
        try {
          if (!msg.message || msg.key.fromMe) continue;

          const jid = msg.key.remoteJid;
          if (!jid || jid === "status@broadcast") continue;

          const texto = extrairTexto(msg);
          if (!texto) continue;

          const comando = texto.toLowerCase().trim();
          const grupo = jid.endsWith("@g.us");

          if (comando === "tabela") {
            await sock.sendMessage(jid, {
              text: criarTabela()
            });
            continue;
          }

          if (comando === "pagamento") {
            await sock.sendMessage(jid, {
              text: criarPagamento()
            });
            continue;
          }

          if (!grupo) continue;

          if (
            !comando.startsWith(".ban") &&
            !comando.startsWith(".grupo")
          ) continue;

          const remetente =
            msg.key.participant ||
            msg.participant ||
            "";

          const metadata = await sock.groupMetadata(jid);

          const participante = metadata.participants.find(p =>
            p.id === remetente ||
            p.phoneNumber === remetente
          );

          const numeroAdmin = numeroJid(
            participante?.phoneNumber || remetente
          );

          const eAdminAutorizado =
            ADMIN_NUMEROS.includes(numeroAdmin) &&
            (
              participante?.admin === "admin" ||
              participante?.admin === "superadmin"
            );

          if (!eAdminAutorizado) {
            await sock.sendMessage(jid, {
              text: "⛔ Apenas o administrador autorizado pode usar este comando."
            });
            continue;
          }

          if (comando === ".grupo f") {
            await sock.groupSettingUpdate(
              jid,
              "announcement"
            );

            await sock.sendMessage(jid, {
              text: "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
            });
            continue;
          }

          if (comando === ".grupo a") {
            await sock.groupSettingUpdate(
              jid,
              "not_announcement"
            );

            await sock.sendMessage(jid, {
              text: "🔓 Grupo aberto. Todos os membros podem enviar mensagens."
            });
            continue;
          }

          if (comando === ".ban") {
            const contexto =
              msg.message.extendedTextMessage?.contextInfo;

            const alvo =
              contexto?.participant ||
              contexto?.mentionedJid?.[0];

            if (!alvo) {
              await sock.sendMessage(jid, {
                text: "⚠️ Responde à mensagem do membro com .ban"
              });
              continue;
            }

            await sock.groupParticipantsUpdate(
              jid,
              [alvo],
              "remove"
            );

            await sock.sendMessage(jid, {
              text: "🚫 Membro removido do grupo."
            });
          }

        } catch (erro) {
          console.error(
            "Erro ao processar mensagem:",
            erro.message
          );
        }
      }
    });

    console.log("Bot STARLINK iniciado.");

  } catch (erro) {
    console.error("Erro ao iniciar:", erro.message);

    setTimeout(() => {
      iniciarBot();
    }, 10000);

  } finally {
    iniciarEmCurso = false;
  }
}

iniciarBot();
              
