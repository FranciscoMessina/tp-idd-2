export interface Cliente {
  // Nombre del cliente
  nombre: string;
  // CUIT, CUIL o DNI
  documento: string;
  // Tipo de entidad del dueño de la cuenta
  tipo: "personaFisica" | "empresa";
  // Direccion de la empresa o persona.
  domicilio: string;
  // Fecha de creacion de la cuenta.
  fechaDeAlta: Date;
  // Puntaje crediticio.
  scoreCrediticio: number;
}

export interface Cuenta {
  // Numero de cuenta;
  numero: number;
  // Tipo:
  tipo: "cajaDeAhorro" | "cuentaCorriente" | "inversion";
  // Moneda de la cuenta
  moneda: "ARS" | "USD";
  // Saldo actual
  saldoActual: number;
  // Estado?
  estado: string;
}

export interface Transaccion {
  tipo: "debito" | "credito" | "transferencia" | "servicio";
  monto: number;
  fechaYHora: Date;
  cuentaOrigen: number;
  // Opcional si no es una transferencia.
  cuentaDestino?: number;
  descripcion?: string;

  // Esto no lo pide en el PDF, pero yo lo agregaria
  tarjetaUtilizada: string;

  canal: "app" | "cajero" | "sucursal";
}

export interface Tarjeta {
  id: string;
  numeroEnmascarado: string;

  tipo: "debito" | "credito";

  limite: number;

  fechaVencimiento: Date;

  estado: string;

  // Referencia a la cuenta que corresponde a esta tarjeta.
  cuentaAsociada: number;
}

export interface AlertaFraude {
  // id de la transferencia asociada a la alaerta
  idTransaccion: string;

  tipo: string; // lavado, smurfing... no se que mas.

  nivelRiesgo: 1 | 2 | 3 | 4 | 5;

  estado: "pendiente" | "investigando" | "cerrada";

  // Fecha del reporte
  fecha: Date;
}

// Asumiendo que es un contacto para transferir.
export interface Beneficiario {
  nombre: string;

  alias: string;

  cbu: number;
}
