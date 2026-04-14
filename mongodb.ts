import { type Db, MongoClient } from "mongodb";
import type { Transaccion } from "./estructura-datos";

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

export async function crearColeccionesConValidacion(db: Db) {
  // Aca definimos validaciones para los documentos.
  await db.createCollection(Colecciones.Transacciones, {
    validator: {
      // Queremos que cumpla todas las condiciones dentro del AND.
      $and: [
        // Definimos con JSONSchema, que campos son requeridos,
        // y los tipos de datos de los mismos.
        {
          $jsonSchema: {
            bsonType: "object",
            title: "Validacion de Transaccion",
            // No validamos cuentaOrigen ni cuentaDestino porque todavia no definimos
            // bien como la logica de negocio haria que se comporten, por ahora tratamos
            // como que siempre tiene que existir cuentaOrigen, pero no siempre cuentaDestino.
            // Pero lo dejamos abierto para modificacion a futuro.
            required: ["tipo", "monto", "canal", "fechaYHora"],
            properties: {
              tipo: {
                // Tiene que ser un string, y uno de los valores en la lista enum
                bsonType: "string",
                enum: ["debito", "credito", "transferencia", "servicio"],
              },
              canal: {
                // Tiene que ser un string, y uno de los valores en la lista enum
                bsonType: "string",
                enum: ["app", "cajero", "sucursal"],
              },
              monto: {
                type: "number",
              },
              fechaYHora: {
                type: "date",
              },
              descripcion: {
                bsonType: "string",
              },
            },
          },
        },
        // Queremos evitar que una transferencia se pueda realizar
        // con la misma cuenta origen y destino.
        {
          $expr: {
            $ne: ["$cuentaOrigen", "$cuentaDestino"],
          },
        },
      ],
    },
  });

  await db.createCollection(Colecciones.Clientes, {
    validator: {
      $jsonSchema: {
        bsonType: "object",
        title: "Validacion de Cliente",
        required: [
          "nombre",
          "documento",
          "tipo",
          "fechaDeAlta",
          "scoreCrediticio",
          "domicilio",
        ],
        properties: {
          nombre: {
            bsonType: "string",
          },
          documento: {
            bsonType: "string",
          },
          tipo: {
            bsonType: "string",
            enum: ["personaFisica", "empresa"],
          },
          fechaDeAlta: {
            bsonType: "date",
          },
          scoreCrediticio: {
            bsonType: "number",
          },
          domicilio: {
            bsonType: "string",
            // required: ["calle", "altura", "localidad", "provincia", "pais"],
            // properties: {
            //   calle: {
            //     type: "string",
            //   },
            //   altura: {
            //     type: "number",
            //   },
            //   localidad: {
            //     type: "string",
            //   },
            //   provincia: {
            //     type: "string",
            //   },
            //   pais: {
            //     type: "string",
            //   },
            // },
          },
        },
      },
    },
  });

  await db.createCollection(Colecciones.Cuentas, {
    validator: {
      $jsonSchema: {
        bsonType: "object",
        title: "Validacion de Cuenta",
        required: [
          "numero",
          "tipo",
          "moneda",
          "saldoActual",
          "estado",
          "idCliente",
        ],
        properties: {
          numero: {
            bsonType: "number",
          },
          tipo: {
            bsonType: "string",
            enum: ["cajaDeAhorro", "cuentaCorriente", "inversion"],
          },
          moneda: {
            bsonType: "string",
            enum: ["ARS"],
          },
          saldoActual: {
            bsonType: "number",
          },
          estado: {
            bsonType: "string",
            enum: ["activa", "bloqueada"],
          },
          idCliente: {
            bsonType: "string",
          },
        },
      },
    },
  });

  await db.createCollection(Colecciones.AlertasFraude, {
    validator: {
      $jsonSchema: {
        bsonType: "object",
        title: "Validacion de Alerta de Fraude",
        required: ["idTransaccion", "tipo", "nivelRiesgo", "estado", "fecha"],
        properties: {
          idTransaccion: {
            type: "string",
          },
          tipo: {
            type: "string",
          },
          nivelRiesgo: {
            type: "int",
            enum: [1, 2, 3, 4, 5],
          },
          estado: {
            type: "string",
            enum: ["pendiente", "investigando", "cerrada"],
          },
          fecha: {
            type: "date",
          },
        },
      },
    },
  });
}

// Punto 3.1.3
export async function crearIndices(db: Db) {
  await db.collection<Transaccion>(Colecciones.Transacciones).createIndexes([
    // Un indice para las ID de cuentas en cada transaccion.
    // Sirve para cuando hacemos busquedas de transacciones por ID de cuenta.
    { key: { cuentaOrigen: 1, fechaYHora: 1 } },
    { key: { cuentaDestino: 1, fechaYHora: 1 } },
    // Indice en cuentaOrigen y tipo para el lookup de la ultima transaccion de debito
    // Ordenado por fecha descendente.
    { key: { cuentaOrigen: 1, tipo: 1, fechaYHora: -1 } },
    // Indice para analisis de volumen de transferencias,
    // El monto lo incluimos para que mongo pueda buscar toda
    // la informacion directamente de memoria sin tener que buscar el documento
    // en disco.
    { key: { tipo: 1, fechaYHora: 1, monto: 1 } },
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
export async function transaccionesInusualmenteAltas(
  db: Db,
  clienteId: string,
) {
  const transaccionesAltas = await db
    .collection(Colecciones.Cuentas)
    .aggregate([
      // Lo primero que hacemos es buscar todas las cuentas que correspondan al cliente que buscamos
      {
        $match: { clienteId },
      },
      // Despues unimos las transacciones que originaron de alguna cuentas de este cliente.
      {
        $lookup: {
          from: "transacciones",
          // Buscamos todas las transacciones donde el valor de cuentaOrigen,
          // sea igual al numero de la cuenta actual.
          localField: "numero",
          foreignField: "cuentaOrigen",
          as: "historiaTransacciones",
        },
      },
      // Agrupas todas las transacciones en un solo documento por el id del cliente.
      {
        $group: {
          _id: "$clienteId",
          transaccionesDeTodasLasCuentas: {
            // Nos queda una lista de listas [transaccionesCuenta1[], transaccionesCuenta2[],...]
            $push: "$historialTransacciones",
          },
        },
      },
      // Combinamos las listas anidadas de transacciones para que quede una lista plana
      // [transaccion1, transaccion2, ....]
      {
        // COn project podemos elegir y modificar las propiedades que queremos de los documentos.
        $project: {
          transaccionesCominadas: {
            // Reduce es una funcion que se puede aplicar a listas
            // es como un acumulador, toma un valor inicial y por cada valor de la lista
            // hace algo, en este caso concatena las listas para que quede una sola.
            $reduce: {
              input: "$transaccionesDeTodasLasCuentas",
              initialValue: [],
              in: {
                $concatArrays: ["$$value", "$$this"],
              },
            },
          },
        },
      },
      {
        // COn project podemos elegir y modificar las propiedades que queremos de los documentos.
        $project: {
          // Queremos calcular el promedio de las ultimas 30 transacciones
          promedioHistorico: {
            // El operador avg en este caso recibe una lista con valores y calcula
            // su promedio.
            $avg: {
              // Con slice podemos elegir cuantos elementos queremos de una lista.
              $slice: [
                {
                  // Aca lo que hacemos es extraer el monto de las transacciones para que nos quede una lista con solo los montos, para poder calcular el promedio. Map es una funcion para transformar listas.
                  $map: {
                    // Aca indicamos sobre que lista trabajar, le decimos que sea $transaccionesCombinadas en orden descendente por fecha.
                    input: {
                      $sortArray: {
                        input: "$transaccionesCombinadas",
                        sortBy: {
                          fechaYHora: -1,
                        },
                      },
                    },
                    // declaramos un alias para cada transaccion que procesamos.
                    as: "t",
                    // aca le decimos que queremos la propiedad monto de cada transaccion.
                    in: "$$t.monto",
                  },
                },
                // Solo queremos 30
                30,
              ],
            },
            // Tambien pasamos las transacciones
            transacciones: "$transaccionesCombinadas",
          },
        },
      },
      // Aca tenemos un solo documento con un formato asi:
      // {
      //  _id: "....",
      //  promedioHistorico: 545....
      //  transacciones: Lista  de transacciones.
      // }
      // Con unwind pasamos cada transaccion de un documento separado,
      // cada transaccion queda en la llave "transacciones" en un documento por separado.
      { $unwind: "$transacciones" },
      // Aca elegimos las propiedades que queremos de cada documento.
      {
        $project: {
          _id: "$transacciones._id",
          monto: "$transacciones.monto",
          cuentaOrigen: "$transacciones.cuentaOrigen",
          fechaYHora: "$transacciones.fechaYHora",
          promedioHistorico: "$promedioHistorico",
          // Ya calculamos el limite que necesitamos para filtrar las que lo superan
          limitePermitido: {
            $multiply: ["$promedioHistorico", 3],
          },
        },
      },
      // Buscamos solo las transacciones que superan el limite permitido
      {
        $match: {
          $expr: {
            $gt: ["$monto", "$limitePermitido"],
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
