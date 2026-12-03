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

const NUMERO_BOT = (process.env.NUMERO_BOT || "258871199047").replace(/\D/g, "");
const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT)
  .split(",")
  .map(n => n.replace(/\D/g, ""))
  .filter(Boolean);

const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const PORT = Number(process.env.PORT || 3000);

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Faltam as variáveis do Supabase no Render.");
  process.exit(1);
}

// =====================================
// TABELA DE PREÇOS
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

// =====================================
// SERVIDOR PARA RENDER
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

async function sbBuscar(tabela, filtros = {}) {
  return sbRequest(tabela, "GET", filtros);
}

async function sbInserir(tabela, dados) {
  const resultado = await sbRequest(tabela, "POST", {}, dados);
  return resultado[0];
}

async function sbAtualizar(tabela, filtros, dados) {
  return sbRequest(tabela, "PATCH", filtros, dados);
}

// =====================================
// FUNÇÕES AUXILIARES
// =====================================

function limparNumero(valor = "") {
  return String(valor).split("@")[0].split(":")[0].replace(/\D/g, "");
}

function ehGrupo(jid) {
  return Boolean(jid && jid.endsWith("@g.us"));
}

function textoDeObjeto(mensagem) {
  if (!mensagem) return "";

  if (mensagem.ephemeralMessage?.message) {
    return textoDeObjeto(mensagem.ephemeralMessage.message);
  }

  if (mensagem.viewOnceMessage?.message) {
    return textoDeObjeto(mensagem.viewOnceMessage.message);
  }

  if (mensagem.viewOnceMessageV2?.message) {
    return textoDeObjeto(mensagem.viewOnceMessageV2.message);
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

function extrairTexto(msg) {
  return textoDeObjeto(msg.message);
}

function contextoMensagem(msg) {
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

  const numeroAutor = msg.key.fromMe
    ? NUMERO_BOT
    : limparNumero(msg.key.participant || "");

  if (!ADMIN_NUMEROS.includes(numeroAutor)) return false;

  try {
    const metadata = await sock.groupMetadata(grupo);

    const participante = metadata.participants.find(p =>
      limparNumero(p.id || "") === numeroAutor ||
      limparNumero(p.phoneNumber || "") === numeroAutor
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
// REGISTAR COMPROVATIVO
// =====================================

async function registarComprovativo(dados, numeroCliente, textoOriginal) {
  const existentes = await sbBuscar("pagamentos", {
    referencia: `eq.${dados.referencia}`,
    limit: "1"
  });

  if (existentes.length) {
    return { duplicado: true };
  }

  const pagamento = await sbInserir("pagamentos", {
    referencia: dados.referencia,
    metodo: "M-Pesa",
    valor: dados.valor,
    nome_destinatario: dados.titular,
    numero_destinatario: dados.destino,
    numero_cliente: numeroCliente,
    estado: "pendente",
    comprovativo_original: textoOriginal
  });

  return { duplicado: false, pagamento };
}

// =====================================
// CLIENTES
// =====================================

async function encontrarOuCriarCliente(numero, nome) {
  const encontrados = await sbBuscar("clientes", {
    whatsapp: `eq.${numero}`,
    limit: "1"
  });

  if (encontrados.length) {
    return encontrados[0];
  }

  return sbInserir("clientes", {
    whatsapp: numero,
    nome: nome || numero,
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
    (soma, venda) => soma + Number(venda.quantidade_mb || 0),
    0
  );

  const totalGasto = vendas.reduce(
    (soma, venda) => soma + Number(venda.valor_mt || 0),
    0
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

  if (!numero) {
    throw new Error("Número do cliente não encontrado.");
  }

  if (!preco) {
    throw new Error("Pacote não encontrado na tabela.");
  }

  if (Number(pagamento.valor) < preco) {
    throw new Error(
      `Pagamento insuficiente. Recebido: ${pagamento.valor}MT. Necessário: ${preco}MT.`
    );
  }

  const vendasExistentes = await sbBuscar("vendas", {
    pagamento_id: `eq.${pagamento.id}`,
    limit: "1"
  });

  if (vendasExistentes.length) {
    throw new Error("Este comprovativo já tem uma venda registada.");
  }

  const cliente = await encontrarOuCriarCliente(numero, numero);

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
// LISTAR CLIENTES E VIP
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
// INTERPRETAR PACOTE
// =====================================

function converterPacote(valor) {
  const texto = String(valor).toLowerCase().replace(/\s/g, "");

  if (texto.endsWith("gb")) {
    const gb = Number(texto.replace("gb", ""));
    if (!Number.isFinite(gb)) return null;
    return gb * 1024;
  }

  if (texto.endsWith("mb")) {
    const mb = Number(texto.replace("mb", ""));
    if (!Number.isFinite(mb)) return null;
    return mb;
  }

  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : null;
}

// =====================================
// PROCESSAR MENSAGENS
// =====================================

async function processarMensagem(sock, msg) {
  const grupo = msg.key.remoteJid;

  if (!grupo || grupo === "status@broadcast") return;

  const texto = extrairTexto(msg);
  if (!texto) return;

  const comando = texto.trim().toLowerCase();
  const fromMe = Boolean(msg.key.fromMe);
  const ctx = contextoMensagem(msg);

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
  if (!fromMe && comando === "tabela") {
    if (ehGrupo(grupo)) {
      await sock.sendMessage(grupo, { text: TABELA });
    }
    return;
  }

  if (!fromMe && comando === "pagamento") {
    if (ehGrupo(grupo)) {
      await sock.sendMessage(grupo, { text: PAGAMENTO });
    }
    return;
  }

  // RECEBER COMPROVATIVO
  if (!fromMe && ehGrupo(grupo)) {
    const dados = extrairComprovativo(texto);

    if (dados) {
      try {
        const participante = msg.key.participant || "";
        const numeroCliente = await obterNumeroCliente(
          sock,
          grupo,
          participante
        );

        const resultado = await registarComprovativo(
          dados,
          numeroCliente,
          texto
        );

        if (resultado.duplicado) {
          await sock.sendMessage(grupo, {
            text: "⚠️ Este comprovativo já foi recebido anteriormente."
          });
          return;
        }

        await sock.sendMessage(grupo, {
          text:
            "✅ Comprovativo recebido!\n\n" +
            `Referência: ${dados.referencia}\n` +
            `Valor: ${dados.valor}MT\n` +
            `Cliente: ${numeroCliente}\n\n` +
            "⏳ Aguarde a confirmação do administrador."
        });
      } catch (erro) {
        console.error("Erro ao registar comprovativo:", erro);
        await sock.sendMessage(grupo, {
          text: "❌ Não foi possível registar o comprovativo. Contacte o administrador."
        });
      }
      return;
    }
  }

  // A PARTIR DAQUI, APENAS ADMINISTRADOR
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
        text: "❌ Não consegui fechar o grupo. Verifica se sou administrador."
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
        text: "❌ Não consegui abrir o grupo. Verifica se sou administrador."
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
        grupo,
        [mencionado],
        "remove"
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
  if (comando.startsWith(".compra") || comando.startsWith(".comprar")) {
    const partes = texto.trim().split(/\s+/);
    const pacoteTexto = partes[1];

    if (!pacoteTexto) {
      await sock.sendMessage(grupo, {
        text: "⚠️ Usa: .compra 2gb\nExemplo: .compra 400mb"
      });
      return;
    }

    if (!ctx.stanzaId || !ctx.participant) {
      await sock.sendMessage(grupo, {
        text: "⚠️ Responde diretamente à mensagem do comprovativo com .compra 2gb"
      });
      return;
    }

    const megabytes = converterPacote(pacoteTexto);

    if (!megabytes || !PRECOS[megabytes]) {
      await sock.sendMessage(grupo, {
        text: "❌ Pacote inválido. Consulta a tabela de preços."
      });
      return;
    }

    try {
      const mensagens = await sock.loadMessage(
        grupo,
        ctx.stanzaId
      ).catch(() => null);

      let textoOriginal = "";

      if (mensagens) {
        textoOriginal = extrairTexto(mensagens);
      }

      const dados = textoOriginal
        ? extrairComprovativo(textoOriginal)
        : null;

      if (!dados) {
        await sock.sendMessage(grupo, {
          text: "❌ Não consegui ler o comprovativo respondido."
        });
        return;
      }

      const administrador = fromMe
        ? NUMERO_BOT
        : limparNumero(msg.key.participant || "");

      const resultado = await aprovarCompra(
        dados.referencia,
        megabytes,
        administrador
      );

      const gb = (megabytes / 1024).toFixed(2);

      await sock.sendMessage(grupo, {
        text:
          "✅ COMPRA CONFIRMADA!\n\n" +
          `📱 Cliente: ${resultado.numero}\n` +
          `📦 Pacote: ${megabytes}MB (${gb}GB)\n` +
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

  // LISTA DE CLIENTES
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
          `🌟 Cl
