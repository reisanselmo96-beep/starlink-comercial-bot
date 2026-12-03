
const http = require("http");
const pino = require("pino");

const NUMERO_BOT = "+258 871 199 047";
const ADMIN_NUMEROS = ["+258 871 199 047"];

const PORT = process.env.PORT || 3000;

const PRECOS = [
  [10, 370],
  [15, 570],
  [20, 750],
  [25, 1024],
  [30, 1150],
  [35, 1300],
  [40, 1600],
  [45, 1800],
  [50, 2048],
  [55, 2150],
  [60, 2350],
  [65, 2580],
  [70, 2780]
];

const servidor = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("STARLINK COMERCIAL - Bot ativo!");
});

servidor.listen(PORT, () => {
  console.log(`Servidor STARLINK ativo na porta ${PORT}`);
});

const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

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

function numeroJid(jid) {
  return (jid || "").split("@")[0].split(":")[0];
}

function formatarTabela() {
  let texto = "*🌐 STARLINK COMERCIAL*\n";
  texto += "*TABELA DE PREÇOS*\n\n";

  for (const [valor, mb] of PRECOS) {
    texto += `💰 ${valor} MT  =  ${mb} MB\n`;
  }

  texto += "\n📲 Escolha o pacote desejado.";
  texto += "\n⭐ Qualidade e confiança!";

  return texto;
}

function mensagemPagamento() {
  return (
    "*💳 PAGAMENTOS - STARLINK COMERCIAL*\n\n" +
    "*M-Pesa:*\n" +
    "Número: 841281459\n" +
    "Nome: Linda\n\n" +
    "*E-Mola:*\n" +
    "Número: 871199047\n" +
    "Nome: Francisco\n\n" +
    "📌 Depois de pagar, envie o comprovativo e o número de destino.\n" +
    "⚠️ O pagamento será confirmado após verificação pelo administrador.\n\n" +
    "_Assinado por STARLINK COMERCIAL_"
  );
}

let socketAtual = null;
let aIniciar = false;
let tentativa = 0;

async function iniciarBot() {
  if (aIniciar) return;
  aIniciar = true;

  try {
    const baileys = await import("@whiskeysockets/baileys");

    const makeWASocket = baileys.default;
    const { useMultiFileAuthState, DisconnectReason } = baileys;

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

    let codigoPedido = false;

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async update => {
      const { connection, lastDisconnect } = update;

      if (connection === "connecting") {
        console.log("A ligar ao WhatsApp...");
      }

      if (connection === "open") {
        tentativa = 0;
        console.log("✅ WHATSAPP LIGADO COM SUCESSO!");
      }

      if (
        connection === "connecting" &&
        !state.creds.registered &&
        !codigoPedido
      ) {
        codigoPedido = true;

        try {
          await esperar(5000);

          if (socketAtual !== sock) return;

          if (!sock.user && !state.creds.registered) {
            const codigo = await sock.requestPairingCode(NUMERO_BOT);

            console.log("--------------------------------");
            console.log("CÓDIGO DE LIGAÇÃO:", codigo);
            console.log("Introduza o código no WhatsApp Business.");
            console.log("--------------------------------");
          }
        } catch (erro) {
          codigoPedido = false;
          console.error("Erro ao pedir código:", erro.message);
        }
      }

      if (connection === "close") {
        const estado =
          lastDisconnect?.error?.output?.statusCode;

        console.log("Ligação encerrada. Estado:", estado);

        if (estado === DisconnectReason.loggedOut) {
          console.log(
            "Sessão terminada. É necessário associar novamente."
          );
          socketAtual = null;
          return;
        }

        tentativa++;
        const atraso = Math.min(5000 * tentativa, 30000);

        console.log(`Nova tentativa em ${atraso / 1000} segundos...`);

        await esperar(atraso);

        if (socketAtual === sock) {
          socketAtual = null;
          iniciarBot();
        }
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return;

      for (const msg of messages) {
        try {
          if (!msg.message || msg.key.fromMe) continue;

          const jid = msg.key.remoteJid;
          if (!jid || jid === "status@broadcast") continue;

          const texto = extrairTexto(msg).trim();
          if (!texto) continue;

          const comando = texto.toLowerCase();
          const grupo = jid.endsWith("@g.us");

          if (comando === "tabela") {
            await sock.sendMessage(jid, {
              text: formatarTabela()
            });
            continue;
          }

          if (comando === "pagamento") {
            await sock.sendMessage(jid, {
              text: mensagemPagamento()
            });
            continue;
          }

          if (!grupo) continue;

          const remetente =
            msg.key.participant ||
            msg.participant ||
            "";

          const metadata = await sock.groupMetadata(jid);

          const participante = metadata.participants.find(p =>
            p.id === remetente ||
            p.phoneNumber === remetente
          );

          const numero = numeroJid(remetente);

          const administrador =
            ADMIN_NUMEROS.includes(numero) ||
            participante?.admin === "admin" ||
            participante?.admin === "superadmin";

          if (!administrador) {
            if (
              comando.startsWith(".ban") ||
              comando.startsWith(".grupo")
            ) {
              await sock.sendMessage(jid, {
                text: "⛔ Apenas administradores podem usar este comando."
              });
            }
            continue;
          }

          if (comando === ".grupo f") {
            await sock.groupSettingUpdate(jid, "announcement");

            await sock.sendMessage(jid, {
              text: "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
            });
            continue;
          }

          if (comando === ".grupo a") {
            await sock.groupSettingUpdate(jid, "not_announcement");

            await sock.sendMessage(jid, {
              text: "🔓 Grupo aberto. Todos os membros podem enviar mensagens."
            });
            continue;
          }

          if (comando === ".ban") {
            const contexto =
              msg.message?.extendedTextMessage?.contextInfo;

            const alvo =
              contexto?.participant ||
              contexto?.mentionedJid?.[0];

            if (!alvo) {
              await sock.sendMessage(jid, {
                text: "⚠️ Responde à mensagem do membro que desejas remover com .ban"
              });
              continue;
            }

            const botNumero = numeroJid(sock.user?.id);

            if (numeroJid(alvo) === botNumero) {
              await sock.sendMessage(jid, {
                text: "Não posso remover a minha própria conta."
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
          console.error("Erro ao processar mensagem:", erro.message);
        }
      }
    });

    console.log("Bot STARLINK iniciado.");
  } catch (erro) {
    console.error("Erro ao iniciar o bot:", erro.message);

    await esperar(10000);
    iniciarBot();
  } finally {
    aIniciar = false;
  }
}

iniciarBot();
    
