import { crearIndices, inicializarBaseDeDatos } from "./mongodb";

async function setup() {
  const { db, client } = await inicializarBaseDeDatos();

  await crearIndices(db);

  await client.close();
}

setup();
