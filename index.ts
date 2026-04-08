import { crearIndices, inicializarBaseDeDatos } from "./mongodb";

async function setup() {
  const { db, client } = await inicializarBaseDeDatos();

  crearIndices(db);

  await client.close();
}
