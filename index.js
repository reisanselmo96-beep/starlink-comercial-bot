const http = require("http");
const pino = require("pino");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require("@whiskeysockets/baileys");

// =====================================
// CONFIGURAÇÕES
// =====================================

const PORT = process.env.PORT || 3000;
const NUMERO_BOT = (process.env.NUMERO_BOT || "258871199047").replace(/\D/g, "");
const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT)
  .split(",").map(n => n.replace(/\D/g, ""));

const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("ERRO: faltam as variáveis do Supabase.");
  process.exit(1);
}

// =====================================
// PREÇOS
// =====================================

const PRECOS = {
  400: 10,
  512: 14,
  800: 20,
  1024: 26,
  1280: 34,
  1530: 42,
  1780: 48,
  2048: 52,
  2300: 61,
  2560: 69,
  3072: 78,
  4096: 104,
  5120: 130,
  10240: 260,
  20480: 520
};

const TABELA = `
𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
╭━━━ Internet ━━━╮
┃
┃ ━━━ DIÁRIO • 24H ━━━
┃ 💰 10MT → 400MB
┃ 💰 14MT → 512MB
┃ 💰 20MT → 800MB
┃ 💰 26MT → 1024MB
┃ 💰 34MT → 1280MB
┃ 💰 42MT → 1530MB
┃ 💰 48MT → 1780MB
┃ 💰 52MT → 2048MB
┃ 💰 61MT → 2300MB
┃ 💰 69MT → 2560MB
┃ 💰 78MT → 3072MB
┃ 💰 104MT → 4096MB
┃ 💰 130MT → 5120MB
┃ 💰 260MT → 10240MB
┃ 💰 520MT → 20480MB
┃
┃ ⚡ ATIVA NA HORA
╰━━━━━━━━━━━━━━━╯
`;

const PAGAMENTO = `
𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
╭━━━ PAGAMENTO ━━━╮
┃
┃ 📱 M-PESA
┃ Número: 841281459
┃ Titular: LINDA
┃
┃ 📱 E-MOLA
┃ Número: 871199047
┃ Titular: FRANCISCO
┃
┃ ⚠️ Envie o comprovativo
┃ para confirmação do pagamento.
╰━━━━━━━━━━━━━━━━╯
`;

const mensagensProcessadas = new Set();
let reconectando = false;

// =====================================
// SERVIDOR RENDER
// =====================================

const servidor = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("STARLINK COMERCIAL - BOT ONLINE");
});

servidor.listen(PORT, "0.0.0.0", () => {
  console.log("Servidor ativo na porta " + PORT);
});

// =====================================
// SUPABASE
// =====================================

async function sbRequest(tabela, metodo = "GET", filtros = {}, dados = null) {
  const params = new URLSearchParams();

  for (const [chave, valor] of Object.entries(filtros)) {
    params.set(chave, String(valor));
  }

  if (!params.has("select")) params.set("select", "*");

  const url = `${SUPABASE_URL}/rest/v1/${tabela}?${params.toString()}`;

  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation"
  };

  const opcoes = { method: metodo, headers };

  if (dados !== null) {
    opcoes.body = JSON.stringify(dados);
  }

  const resposta = await fetch(url, opcoes);
  const texto = await resposta.text();

  if (!resposta.ok) {
    throw new Error(`Supabase ${tabela}: ${resposta.status} ${texto}`);
  }

  return texto ? JSON.parse(texto) : [];
}

const sbBuscar = (tabela, filtros = {}) =>
  sbRequest(tabela, "GET", filtros);

const sbInserir = async (tabela, dados) => {
  const resultado = await sbRequest(tabela, "POST", {}, dados);
  return resultado[0];
};

const sbAtualizar = (tabela, filtros, dados) =>
  sbRequest(tabela, "PATCH", filtros, dados);

// =====================================
// FUNÇÕES AUXILIARES
// =====================================

function limparNumero(valor = "") {
  return String(valor).split("@")[0].split(":")[0].replace(/\D/g, "");
}

function ehGrupo(jid) {
  return Boolean(jid && jid.endsWith("@g.us"));
}

function extrairTexto(mensagem) {
  if (!mensagem) return "";

  if (mensagem.ephemeralMessage?.message) {
    return extrairTexto(mensagem.ephemeralMessage.message);
  }

  if (mensagem.viewOnceMessage?.message) {
    return extrairTexto(mensagem.viewOnceMessage.message);
  }

  if (mensagem.viewOnceMessageV2?.message) {
    return extrairTexto(mensagem.viewOnceMessageV2.message);
  }

  return (
    mensagem.conversation ||
    mensagem.extendedTextMessage?.text ||
    mensagem.imageMessage?.caption ||
    mensagem.videoMessage?.caption ||
    mensagem.documentMessage?.caption ||
    ""
  ).trim();
}

function obterContexto(msg) {
  const m = msg.message || {};

  return (
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    {}
  );
}

function extrairComprovativo(texto) {
  if (!/^Confirmado\b/i.test(texto)) return null;

  const referencia = texto.match(/Confirmado\s+([A-Z0-9]+)\./i);
  const valor = texto.match(/Transferiste\s+([\d.,]+)\s*MT/i);
  const destino = texto.match(/para\s+(\d{9,15})\s*-\s*(.+?)\s+aos?\s/i);

  if (!referencia || !valor) return null;

  return {
    referencia: referencia[1].toUpperCase(),
    valor: Number(valor[1].replace(",", ".")),
    destino: destino ? destino[1] : "Não identificado",
    titular: destino ? destino[2].trim() : "Não identificado"
  };
}

function converterPacote(valor) {
  const texto = String(valor).toLowerCase().replace(/\s/g, "");

  if (texto.endsWith("gb")) {
    return Number(texto.replace("gb", "")) * 1024;
  }

  if (texto.endsWith("mb")) {
    return Number(texto.replace("mb", ""));
  }

  return Number(texto);
}

async function obterNumeroCliente(sock, grupo, participanteJid) {
  try {
    const metadata = await sock.groupMetadata(grupo);
    const participante = metadata.participants.find(p =>
      p.id === participanteJid
    );

    if (participante?.phoneNumber) {
      return limparNumero(participante.phoneNumber);
    }
  } catch (erro) {
    console.log("Erro ao consultar participante:", erro.message);
  }

  return limparNumero(participanteJid);
}

// =====================================
// VERIFICAR ADMINISTRADOR
// =====================================

async function verificarAdministrador(sock, grupo, msg) {
  if (!ehGrupo(grupo)) return false;

  const numero = msg.key.fromMe
    ? NUMERO_BOT
    : limparNumero(msg.key.participant || "");

  if (!ADMIN_NUMEROS.includes(numero)) return false;

  try {
    const metadata = await sock.groupMetadata(grupo);

    const participante = metadata.participants.find(p =>
      limparNumero(p.id || "") === numero ||
      limparNumero(p.phoneNumber || "") === numero
    );

    return Boolean(
      participante &&
      (participante.admin === "admin" ||
       participante.admin === "superadmin")
    );
  } catch (erro) {
    console.log("Erro ao verificar administrador:", erro.message);
    return false;
  }
}

// =====================================
// REGISTAR COMPROVATIVO PENDENTE
// =====================================

async function registarComprovativo(dados, numero, texto) {
  const existentes = await sbBuscar("pagamentos", {
    referencia: `eq.${dados.referencia}`,
    limit: "1"
  });

  if (existentes.length) {
    return { duplicado: true };
  }

  await sbInserir("pagamentos", {
    referencia: dados.referencia,
    metodo: "M-Pesa",
    valor: dados.valor,
    nome_destinatario: dados.titular,
    numero_destinatario: dados.destino,
    numero_cliente: numero,
    estado: "pendente",
    comprovativo_original: texto
  });

  return { duplicado: false };
}

// =====================================
// CLIENTES E HISTÓRICO
// =====================================

async function encontrarOuCriarCliente(numero) {
  const encontrados = await sbBuscar("clientes", {
    whatsapp: `eq.${numero}`,
    limit: "1"
  });

  if (encontrados.length) return encontrados[0];

  return sbInserir("clientes", {
    whatsapp: numero,
    nome: numero,
    numero_receber: numero,
    total_compras: 0,
    total_mb: 0,
    total_gasto: 0
  });
}

async function atualizarTotaisCliente(clienteId) {
  const vendas = await sbBuscar("vendas", {
    cliente_id: `eq.${clienteId}`,
    estado: "eq.confirmado"
  });

  const totalMB = vendas.reduce(
    (s, v) => s + Number(v.quantidade_mb || 0), 0
  );

  const totalGasto = vendas.reduce(
    (s, v) => s + Number(v.valor_mt || 0), 0
  );

  await sbAtualizar("clientes", {
    id: `eq.${clienteId}`
  }, {
    total_compras: vendas.length,
    total_mb: totalMB,
    total_gasto: totalGasto,
    ultima_compra: new Date().toISOString()
  });

  return {
    totalCompras: vendas.length,
    totalMB,
    totalGasto
  };
}

// =====================================
// APROVAR COMPRA
// =====================================

async function aprovarCompra(referencia, megabytes, administrador) {
  const pagamentos = await sbBuscar("pagamentos", {
    referencia: `eq.${referencia}`,
    limit: "1"
  });

  if (!pagamentos.length) {
    throw new Error("Comprovativo não encontrado.");
  }

  const pagamento = pagamentos[0];

  if (pagamento.estado === "aprovado") {
    throw new Error("Este pagamento já foi aprovado.");
  }

  const numero = limparNumero(pagamento.numero_cliente);
  const preco = PRECOS[megabytes];

  if (!numero) throw new Error("Número do cliente não encontrado.");
  if (!preco) throw new Error("Pacote não existe na tabela.");
  if (Number(pagamento.valor) < preco) {
    throw new Error("O valor pago é inferior ao preço do pacote.");
  }

  const vendasExistentes = await sbBuscar("vendas", {
    pagamento_id: `eq.${pagamento.id}`,
    limit: "1"
  });

  if (vendasExistentes.length) {
    throw new Error("Este comprovativo já tem uma venda registada.");
  }

  const cliente = await encontrarOuCriarCliente(numero);

  await sbInserir("vendas", {
    cliente_id: cliente.id,
    pagamento_id: pagamento.id,
    valor_mt: preco,
    quantidade_mb: megabytes,
    destino: numero,
    estado: "confirmado"
  });

  await sbAtualizar("pagamentos", {
    id: `eq.${pagamento.id}`
  }, {
    estado: "aprovado",
    aprovado_em: new Date().toISOString(),
    aprovado_por: administrador
  });

  const totais = await atualizarTotaisCliente(cliente.id);

  return { numero, totais };
}

// =====================================
// CONSULTAS
// =====================================

async function listarClientes() {
  return sbBuscar("clientes", {
    select: "whatsapp,nome,total_compras,total_mb,total_gasto",
    order: "total_mb.desc",
    limit: "30"
  });
}

async function listarVIP() {
  return sbBuscar("clientes", {
    select: "whatsapp,nome,total_compras,total_mb,total_gasto",
    total_mb: "gte.5120",
    order: "total_mb.desc",
    limit: "50"
  });
}

async function gerarRelatorio() {
  const clientes = await sbBuscar("clientes", {
    select: "id,total_mb"
  });

  const vendas = await sbBuscar("vendas", {
    select: "valor_mt,quantidade_mb",
    estado: "eq.confirmado"
  });

  return {
    clientes: clientes.length,
    vip: clientes.filter(c => Number(c.total_mb) >= 5120).length,
    compras: vendas.length,
    totalMB: vendas.reduce(
      (s, v) => s + Number(v.quantidade_mb || 0), 0
    ),
    totalMT: vendas.reduce(
      (s, v) => s + Number(v.valor_mt || 0), 0
    )
  };
}

// =====================================
// PROCESSAR MENSAGENS
// =====================================

async function processarMensagem(sock, msg) {
  const grupo = msg.key.remoteJid;
  if (!grupo || grupo === "status@broadcast") return;

  const texto = extrairTexto(msg.message);
  if (!texto) return;

  const comando = texto.trim().toLowerCase();
  const fromMe = Boolean(msg.key.fromMe);
  const ctx = obterContexto(msg);

  const comandoAdmin =
    comando.startsWith(".ban") ||
    comando.startsWith(".grupo") ||
    comando.startsWith(".compra") ||
    comando.startsWith(".comprar") ||
    comando === ".clientes" ||
    comando === ".vip" ||
    comando === ".relatorio";

  if (fromMe && !comandoAdmin) return;

  // COMANDOS PÚBLICOS
  if (!fromMe && comando === "tabela" && ehGrupo(grupo)) {
    await sock.sendMessage(grupo, { text: TABELA });
    return;
  }

  if (!fromMe && comando === "pagamento" && ehGrupo(grupo)) {
    await sock.sendMessage(grupo, { text: PAGAMENTO });
    return;
  }

  // RECEBER COMPROVATIVO
  if (!fromMe && ehGrupo(grupo)) {
    const dados = extrairComprovativo(texto);

    if (dados) {
      try {
        const participante = msg.key.participant || "";
        const numero = await obterNumeroCliente(
          sock, grupo, participante
        );

        const resultado = await registarComprovativo(
          dados, numero, texto
        );

        if (resultado.duplicado) {
          await sock.sendMessage(grupo, {
            text: "⚠️ Este comprovativo já foi recebido anteriormente."
          });
          return;
        }

        await sock.sendMessage(grupo, {
          text:
            "✅ COMPROVATIVO RECEBIDO!\n\n" +
            `Referência: ${dados.referencia}\n` +
            `Valor: ${dados.valor}MT\n` +
            `Cliente: ${numero}\n\n` +
            "⏳ Aguarde a confirmação do administrador."
        });
      } catch (erro) {
        console.error("Erro no comprovativo:", erro);
        await sock.sendMessage(grupo, {
          text: "❌ Não foi possível registar o comprovativo. Contacte o administrador."
        });
      }
      return;
    }
  }

  // COMANDOS ADMINISTRATIVOS
  if (!comandoAdmin) return;

  const autorizado = await verificarAdministrador(sock, grupo, msg);

  if (!autorizado) {
    if (fromMe) {
      await sock.sendMessage(grupo, {
        text: "❌ Não foi possível confirmar as permissões de administrador."
      });
    }
    return;
  }

  // FECHAR GRUPO
  if (comando === ".grupo f") {
    try {
      await sock.groupSettingUpdate(grupo, "announcement");
      await sock.sendMessage(grupo, {
        text: "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
      });
    } catch (erro) {
      await sock.sendMessage(grupo, {
        text: "❌ Não consegui fechar o grupo. Verifica as permissões do bot."
      });
    }
    return;
  }

  // ABRIR GRUPO
  if (comando === ".grupo a") {
    try {
      await sock.groupSettingUpdate(grupo, "not_announcement");
      await sock.sendMessage(grupo, {
        text: "🔓 Grupo aberto. Todos podem enviar mensagens."
      });
    } catch (erro) {
      await sock.sendMessage(grupo, {
        text: "❌ Não consegui abrir o grupo. Verifica as permissões do bot."
      });
    }
    return;
  }

  // BANIR MEMBRO
  if (comando === ".ban") {
    const mencionado = ctx.participant;

    if (!mencionado) {
      await sock.sendMessage(grupo, {
        text: "⚠️ Responde à mensagem do membro com .ban"
      });
      return;
    }

    try {
      await sock.groupParticipantsUpdate(
        grupo, [mencionado], "remove"
      );

      await sock.sendMessage(grupo, {
        text: "✅ Membro removido do grupo."
      });
    } catch (erro) {
      await sock.sendMessage(grupo, {
        text: "❌ Não foi possível remover o membro."
      });
    }
    return;
  }

  // APROVAR COMPRA
  if (comando.startsWith(".compra") ||
      comando.startsWith(".comprar")) {

    const partes = texto.trim().split(/\s+/);
    const megabytes = converterPacote(partes[1] || "");

    if (!megabytes || !PRECOS[megabytes]) {
      await sock.sendMessage(grupo, {
        text: "⚠️ Usa .compra 2gb ou .compra 400mb"
      });
      return;
    }

    if (!ctx.quotedMessage) {
      await sock.sendMessage(grupo, {
        text: "⚠️ Responde diretamente ao comprovativo com .compra 2gb"
      });
      return;
    }

    const textoComprovativo = extrairTexto(ctx.quotedMessage);
    const dados = extrairComprovativo(textoComprovativo);

    if (!dados) {
      await sock.sendMessage(grupo, {
        text: "❌ A mensagem respondida não parece ser um comprovativo M-Pesa válido."
      });
      return;
    }

    try {
      const administrador = fromMe
        ? NUMERO_BOT
        : limparNumero(msg.key.participant || "");

      const resultado = await aprovarCompra(
        dados.referencia, megabytes, administrador
      );

      await sock.sendMessage(grupo, {
        text:
          "✅ COMPRA CONFIRMADA!\n\n" +
          `📱 Cliente: ${resultado.numero}\n` +
          `📦 Pacote: ${megabytes}MB\n` +
          `💰 Valor: ${PRECOS[megabytes]}MT\n\n` +
          "📊 HISTÓRICO DO CLIENTE\n" +
          `🛒 Compras: ${resultado.totais.totalCompras}\n` +
          `📦 Total comprado: ${resultado.totais.totalMB}MB\n` +
          `💵 Total gasto: ${resultado.totais.totalGasto.toFixed(2)}MT\n\n` +
          (resultado.totais.totalMB >= 5120
            ? "🌟 CLIENTE VIP!"
            : "Obrigado por comprar na STARLINK COMERCIAL!")
      });
    } catch (erro) {
      console.error("Erro ao aprovar compra:", erro);
      await sock.sendMessage(grupo, {
        text: "❌ Erro ao aprovar compra:\n" + erro.message
      });
    }
    return;
  }

  // LISTAR CLIENTES
  if (comando === ".clientes") {
    try {
      const clientes = await listarClientes();

      if (!clientes.length) {
        await sock.sendMessage(grupo, {
          text: "Ainda não existem clientes registados."
        });
        return;
      }

      let resposta = "📋 CLIENTES STARLINK COMERCIAL\n\n";

      clientes.forEach((c, i) => {
        resposta +=
          `${i + 1}. ${c.nome || "Cliente"}\n` +
          `📱 ${c.whatsapp}\n` +
          `📦 ${c.total_mb}MB\n` +
          `🛒 ${c.total_compras} compras\n` +
          `💰 ${Number(c.total_gasto).toFixed(2)}MT\n\n`;
      });

      await sock.sendMessage(grupo, { text: resposta });
    } catch (erro) {
      console.error(erro);
      await sock.sendMessage(grupo, {
        text: "❌ Erro ao consultar clientes."
      });
    }
    return;
  }

  // CLIENTES VIP
  if (comando === ".vip") {
    try {
      const clientes = await listarVIP();

      if (!clientes.length) {
        await sock.sendMessage(grupo, {
          text: "Ainda não existem clientes VIP."
        });
        return;
      }

      let resposta = "🌟 CLIENTES VIP STARLINK COMERCIAL\n\n";

      clientes.forEach((c, i) => {
        resposta +=
          `${i + 1}. ${c.nome || "Cliente"}\n` +
          `📱 ${c.whatsapp}\n` +
          `📦 ${c.total_mb}MB\n` +
          `💰 ${Number(c.total_gasto).toFixed(2)}MT\n\n`;
      });

      await sock.sendMessage(grupo, { text: resposta });
    } catch (erro) {
      console.error(erro);
      await sock.sendMessage(grupo, {
        text: "❌ Erro ao consultar VIP."
      });
    }
    return;
  }

  // RELATÓRIO
  if (comando === ".relatorio") {
    try {
      const r = await gerarRelatorio();

      await sock.sendMessage(grupo, {
        text:
          "📊 RELATÓRIO STARLINK COMERCIAL\n\n" +
          `👥 Clientes: ${r.clientes}\n` +
          `🌟 Clientes VIP: ${r.vip}\n` +
          `🛒 Vendas: ${r.compras}\n` +
          `📦 Internet vendida: ${r.totalMB}MB\n` +
          `💰 Total vendido: ${r.totalMT.toFixed(2)}MT`
      });
    } catch (erro) {
      console.error(erro);
      await sock.sendMessage(grupo, {
        text: "❌ Erro ao gerar relatório."
      });
    }
  }
}

// =====================================
// INICIAR WHATSAPP
// =====================================

async function iniciarWhatsApp() {
  if (reconectando) return;
  reconectando = true;

  try {
    const { state, saveCreds } =
      await useMultiFileAuthState(AUTH_DIR);

    const sock = makeWASocket({
      auth: state,
      logger: pino({ level: "silent" }),
      printQRInTerminal: true,
      browser: ["STARLINK COMERCIAL", "Chrome", "1.0.0"],
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log("NOVO QR CODE DISPONÍVEL. Associa o WhatsApp.");
      }

      if (connection === "connecting") {
        console.log
