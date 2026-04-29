export type CalendarModule =
    | 'turnos'
    | 'supervisores'
    | 'sobretiempos'
    | 'subsistencias'
    | 'vacaciones'
    | 'bitacora'
    | 'reclamos_en_linea'
    | 'servicios_en_linea';

export type ShiftClass = '4-2' | '5-2';

export interface Agente {
    id: number;
    nombre: string;
    apellido?: string;
    legajo?: string;
    activo: boolean;
    calendarios_habilitados?: CalendarModule[];
    creado_en: string;
}

export interface Turno {
    id: number;
    codigo: string;
    hora: string;
    hora_inicio: string;
    hora_fin: string;
    color?: string | null;
    nombre?: string | null;
    modulo_calendario?: CalendarModule;
}

export interface Motivo {
    id: number;
    nombre: string;
    descripcion?: string;
}

export type SolicitudTipo = 'vacaciones' | 'cambio_turno';
export type SolicitudEstado = 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';

export interface SolicitudMotivo {
    id: number;
    tipo: SolicitudTipo;
    motivo_id: number;
    agente_id: number;
    anio: number;
    mes: number;
    dia: number;
    fecha_inicial?: string | null;
    fecha_final?: string | null;
    agente_cambio_id?: number | null;
    turno_id?: number | null;
    comentario?: string | null;
    modulo_calendario?: CalendarModule;
    estado: SolicitudEstado;

    turno_origen_agente?: number | null;
    turno_origen_cambio?: number | null;
    turno_final_agente?: number | null;
    turno_final_cambio?: number | null;

    creado_en?: string | null;
    aprobado_en?: string | null;
}

export interface HorasMensuales {
    id: number;
    agente_id: number;
    anio: number;
    mes: number;
    dia: number;
    turno_id: number;
    motivo_id: number;
    horas_extras: number;
    horas_suplementarias: number;
    horas_100: number;
    horas_50: number;
    horas_nocturnas: number;
    horas_25: number;
    creado_en: string;
    modulo_calendario?: CalendarModule;
    es_cambio_turno?: boolean;
}

export interface ResumenMotivo {
    id: number;
    agente_id: number;
    anio: number;
    mes: number;
    motivo_id: number;
    horas: number;
    costo: number;
    creado_en: string;
}

export interface AcumuladoAnual {
    id: number;
    agente_id: number;
    anio: number;
    total_horas_extras: number;
    total_horas_suplementarias: number;
    total_horas_100: number;
    total_horas_50: number;
    total_horas_nocturnas: number;
    total_horas_25: number;
    total_horas_100_sin_nocturnas: number;
    creado_en: string;
}

export interface Usuario {
    id: number;
    username: string;
    nombre_completo: string;
    rol_id: number;
    activo: boolean;
    creado_en: string;
}

export interface Rol {
    id: number;
    nombre: string;
}

export interface AsignacionCalendario {
    id: number;
    agente_id: number;
    modulo_calendario: CalendarModule;
    clase_turno: ShiftClass;
    codigo_identificacion: string;
    color_identificacion: string;
    fecha_inicio: string;
    fecha_fin: string;
    activo: boolean;
}

export interface FranjaHoraria {
    id: number;
    nombre: string;
    hora_inicio: string;  // "HH:MM:SS"
    hora_fin: string;     // "HH:MM:SS"
    orden: number;
    activo: boolean;
}

export interface DestinatarioCorreo {
    id: number;
    email: string;
    nombre?: string | null;
    activo: boolean;
    creado_en?: string | null;
}

export interface HistorialCorreo {
    id: number;
    usuario_id?: number | null;
    modulo_calendario?: string | null;
    asunto: string;
    destinatarios: string;
    estado: string;
    detalle_error?: string | null;
    creado_en?: string | null;
}

export interface DashboardMetricasOperativasFila {
    agente_id: number;
    nombre: string;
    total_horas_extras: number;
    total_horas_extras_hms: string;
    total_horas_suplementarias: number;
    total_horas_suplementarias_hms: string;
    total_horas_100: number;
    total_horas_100_hms: string;
    total_horas_50: number;
    total_horas_50_hms: string;
    total_horas_nocturnas: number;
    total_horas_nocturnas_hms: string;
    total_horas_25: number;
    total_horas_25_hms: string;
    total_sobretiempos_mes: number;
    total_sobretiempos_mes_hms: string;
    dias_trabajados: number;
    dias_cobrados_subsistencias: number;
    total_subsistencias_dolares: number;
    subsistencia_valor_por_turno: number;
}

export interface DashboardMetricasOperativasTotales {
    total_horas_extras: number;
    total_horas_extras_hms?: string;
    total_horas_suplementarias: number;
    total_horas_suplementarias_hms?: string;
    total_horas_100: number;
    total_horas_100_hms?: string;
    total_horas_50: number;
    total_horas_50_hms?: string;
    total_horas_nocturnas: number;
    total_horas_nocturnas_hms?: string;
    total_horas_25: number;
    total_horas_25_hms?: string;
    total_sobretiempos_mes: number;
    total_sobretiempos_mes_hms?: string;
    total_dias_trabajados: number;
    total_dias_cobrados_subsistencias: number;
    total_subsistencias_dolares: number;
    subsistencia_valor_por_turno: number;
}

export interface DashboardMetricasOperativasResponse {
    anio: number;
    mes: number;
    filas: DashboardMetricasOperativasFila[];
    totales: DashboardMetricasOperativasTotales;
}
