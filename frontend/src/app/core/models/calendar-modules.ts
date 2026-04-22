import { CalendarModule } from './models';

export interface CalendarModuleOption {
    key: CalendarModule;
    label: string;
    route: string;
    code: string;
    color: string;
}

export const CALENDAR_MODULES: CalendarModuleOption[] = [
    { key: 'turnos', label: 'Turnos', route: '/asignacion/turnos', code: 'TUR', color: '#1F6FEB' },
    { key: 'supervisores', label: 'Supervisores', route: '/asignacion/supervisores', code: 'SUP', color: '#2563EB' },
    { key: 'sobretiempos', label: 'Sobretiempos', route: '/asignacion/sobretiempos', code: 'SOB', color: '#0EA5E9' },
    { key: 'subsistencias', label: 'Subsistencias', route: '/asignacion/subsistencias', code: 'SUB', color: '#0369A1' },
    { key: 'vacaciones', label: 'Vacaciones', route: '/asignacion/vacaciones', code: 'VAC', color: '#2DA44E' },
    { key: 'bitacora', label: 'Bitácora', route: '/asignacion/bitacora', code: 'BIT', color: '#8957E5' },
    { key: 'reclamos_en_linea', label: 'Reclamos en Línea', route: '/asignacion/reclamos_en_linea', code: 'REC', color: '#BF8700' },
    { key: 'servicios_en_linea', label: 'Servicios en Línea', route: '/asignacion/servicios_en_linea', code: 'SER', color: '#D1242F' },
];

export const DEFAULT_CALENDAR_MODULE: CalendarModule = 'turnos';

export const CALENDAR_MODULE_KEYS = new Set(CALENDAR_MODULES.map((item) => item.key));
