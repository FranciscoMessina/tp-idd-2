import { type Db, MongoClient } from "mongodb";

const Colecciones = {
  Transacciones: "transacciones",
  Clientes: "clientes",
  Cuentas: "cuentas",
  AlertasFraude: "alertas",
};

const DATABASE_URI = "mongodb://localhost:27017/";
const DATABASE_NAME = "tpBancoIDD2";

export async function inicializarBaseDeDatos() {
  // Inicializamos la conexion a la base de datos
  try {
    const mongoClient = new MongoClient(DATABASE_URI);

    await mongoClient.connect();

    return { db: mongoClient.db(DATABASE_NAME), client: mongoClient };
  } catch (error) {
    console.error("No se logro conectar a la base de datos", error);
    process.exit();
  }
}

// Punto 3.1.3
export async function crearIndices(db: Db) {
  await db.collection(Colecciones.Transacciones).createIndexes([
    // Un indice para las ID de cuentas en cada transaccion.
    // Sirve para cuando hacemos busquedas de transacciones por ID de cuenta.
    { key: { cuentaOrigen: 1, fecha: 1 } },
    { key: { cuentaDestino: 1, fecha: 1 } },
    // Indice en cuentaOrigen y tipo para el lookup de la ultima transaccion de debito
    // Ordenado por fecha descendente.
    { key: { cuentaOrigen: 1, tipo: 1, fecha: -1 } },
    // Indice para analisis de volumen de transferencias,
    // El monto lo incluimos para que mongo pueda buscar toda
    // la informacion directamente de memoria sin tener que buscar el documento
    // en disco.
    { key: { tipo: 1, fecha: 1, monto: 1 } },
  ]);

  // Indice para buscar cuentas con saldos negativos.
  await db.collection(Colecciones.Cuentas).createIndex({
    saldoActual: 1,
  });

  // Indice unico en numero de Cuenta (No podemos tener mas de una cuenta con el mismo numero.)
  await db.collection(Colecciones.Cuentas).createIndex(
    {
      numero: 1,
    },
    { unique: true },
  );

  // Indice para buscar alertas por tipo, ordenadas por riesgo descendiente
  await db.collection(Colecciones.AlertasFraude).createIndex({
    estado: 1,
    nivelRiesgo: -1,
  });
}

// Punto 3.1.4b
export async function transaccionesInusualmenteAltas(db: Db, idCuenta: string) {
  const transaccionesAltas = await db
    .collection(Colecciones.Transacciones)
    .aggregate([
      {
        $match: { cuentaOrigen: idCuenta },
      },
      // Ordenamos de mas reciente a mas antigua.
      { $sort: { fecha: -1 } },
      // Limitamos a 30 resultados.
      { $limit: 30 },
      // Agrupamos
      {
        $group: {
          // Queda todo en un solo bloque
          _id: null,
          // Calculamos el promedio de los montos.
          promedio: { $avg: "$monto" },
          // guardamos los documentos originales, en un array para no perderlos.
          docs: { $push: "$$ROOT" },
        },
      },
      // Transformamos cada elemento del array $docs en documentos, para tener las 30 transacciones pero con el valor promedio adjunto.
      { $unwind: "$docs" },

      // Combinamos los documentos con el promedio y le agregamos umbral y promedioUltimas30
      {
        $replaceRoot: {
          newRoot: {
            $mergeObjects: [
              "$docs",
              {
                promedioUltimas30: "$promedio",
                umbral: {
                  $multiply: ["$promedio", 3],
                },
              },
            ],
          },
        },
      },
      // Aca buscamos solo las transacciones que su monto  supere 3 veces el promedio.
      {
        $match: {
          $expr: {
            $gt: ["$monto", "$umbral"],
          },
        },
      },
    ])
    .toArray();
  console.log("Transacciones Altas", transaccionesAltas);

  return transaccionesAltas;
}

// Punto 3.1.4c
export async function cuentasConSaldoNegativo(db: Db) {
  const cuentasNegativas = await db
    .collection(Colecciones.Cuentas)
    .aggregate([
      // Filtramos las cuentas que tengan un saldo menos a 0
      { $match: { saldoActual: { $lt: 0 } } },
      // Hacemos un lookup para buscar la ultima transaccion de la cuenta (algo parecido a un JOIN en SQL)
      {
        $lookup: {
          // De que coleccion queremos buscar
          from: "transacciones",
          // Declaramos variables para usar en el pipeline
          let: { numeroCuenta: "$numero" },
          // Operaciones a realizar en la coleccion objetivo.
          pipeline: [
            {
              // Filtramos que la cuenta de origen sea la de la cuenta actual. (se repite para cada cuenta que resulta del filtro anterior.) y que la transaccion sea de debito.
              $match: {
                $expr: {
                  $eq: ["$cuentaOrigen", "$$numeroCuenta"],
                },
                tipo: "debito",
              },
            },
            { $sort: { fecha: -1 } },
            { $limit: 1 },
          ],
          // Como queremos que se llame el documento obtenido.
          as: "ultimaTransaccion",
        },
      },
    ])
    .toArray();

  console.log("Cuentas con saldo negativo", cuentasNegativas);

  return cuentasNegativas;
}

// Punto 3.1.4a
export async function extractoDeCuenta(
  db: Db,
  idCuenta: string,
  inicioPeriodo: Date,
  finPeriodo: Date,
) {
  // una agregacion ejecuta una serie de operaciones para obtener un resultado de una coleccion, el resultado de cada operacion es el input de la siguente.
  const extractoDeCuenta = await db
    .collection(Colecciones.Transacciones)
    .aggregate([
      // Empezamos filtrando las transacciones que correspondan a la cuenta y el periodo deseado
      {
        $match: {
          $or: [{ cuentaOrigen: idCuenta }, { cuentaDestino: idCuenta }],
          fecha: { $gte: inicioPeriodo, $lte: finPeriodo },
        },
      },
      // Ordenamos las transacciones cronologicamente.
      { $sort: { fecha: 1 } },
      // Agregamos un campo a cada transaccion indicando como impacto a la cuenta
      {
        // Esto agrega un campo a cada documento de la agregacion
        $addFields: {
          impactoSaldo: {
            // Revisamos si la transaccion es de salida o entrada
            $expr: {
              $cond: {
                if: {
                  $eq: ["$cuentaOrigen", 6969411484],
                },
                then: { $multiply: ["$monto", -1] },
                else: "$monto",
              },
            },
          },
        },
      },
      // Calculamos el total de los impactos de las transacciones.
      {
        // Sirve para hacer calculos a partir de un conjunto de documentos.
        $setWindowFields: {
          sortBy: { fecha: 1 },
          output: {
            saldoAcumulado: {
              $sum: "$impactoSaldo",
              window: {
                // Le indicamos que revise todos los docuemntos desde el inicio de los resultados hasta el documento actual.
                documents: ["unbounded", "current"],
              },
            },
          },
        },
      },
    ])
    .toArray();

  console.log("Extracto de Cuenta", extractoDeCuenta);

  return extractoDeCuenta;
}

// Punto 3.1.4d
export async function volumenDeTransferencias(db: Db) {
  // Yo aca agregaria un filtro de periodo, para eficientizar la consulta.
  const reporteDeTransferencias = await db
    .collection(Colecciones.Transacciones)
    .aggregate([
      // Solo queremos las tranferencias, no otros tipos de transacciones.
      { $match: { tipo: "transferencia" } },
      // Las agrupamos por dia y hora
      {
        $group: {
          _id: {
            // Obtenemos el dia de la semana de la operaicon.
            dia: { $dayOfWeek: "$fecha" },
            // Obtenemos la hora de la operacion
            hora: { $hour: "$fecha" },
          },
          // Sumamos el monto de las operaciones que ocurren el mismo dia en la misma hora.
          volumenTotal: {
            $sum: "$monto",
          },
          cantidad: {
            $sum: 1,
          },
        },
      },
      { $sort: { "_id.dia": 1, "_id.hora": 1 } },
    ])
    .toArray();

  console.log("Reporte de transferencias", reporteDeTransferencias);

  return reporteDeTransferencias;
}

// Punto 3.1.4e
export async function alertasPendientes(db: Db) {
  const alertasPendientes = await db
    .collection(Colecciones.AlertasFraude)
    .find({
      estado: "pendiente",
    })
    .sort({
      nivelRiesgo: -1,
    })
    .toArray();

  console.log("Alertas Pendientes", alertasPendientes);

  return alertasPendientes;
}
