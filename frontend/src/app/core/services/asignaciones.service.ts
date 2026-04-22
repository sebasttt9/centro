import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';
import { CalendarModule } from '../models/models';

export interface Asignacion {
    id: number;
    agente_id: number;
    anio: number;
    mes: number;
    dia: number;
    turno_id: number | null;
    motivo_id?: number | null;
    modulo_calendario?: CalendarModule;
    subsistencia_invalida?: boolean;
    subsistencia_valor?: number;
    subsistencia_turno_cumplido?: number;
    es_sobretiempo?: boolean;
    hora_inicio?: string | null;
    hora_fin?: string | null;
    modulo_referencia?: CalendarModule | null;
}

export interface MensualConsolidado {
    anio: number;
    mes: number;
    horas_por_modulo: Partial<Record<CalendarModule, Asignacion[]>>;
    reglas_activas: any[];
}

@Injectable({ providedIn: 'root' })
export class AsignacionesService {
    /**
     * Asigna múltiples turnos en lote (bulk) para optimizar la carga masiva.
     * Espera un array de objetos con agente_id, anio, mes, dia, turno_id, motivo_id (opcional).
     */
    bulkAsignarTurnos(asignaciones: Partial<Asignacion>[]): Observable<any> {
        return this.http.post<any>(`${this.api}/bulk-asignar`, asignaciones);
    }
    private api = `${environment.apiUrl}/horas`;

    constructor(private http: HttpClient) { }

    asignarTurno(
        agente_id: number,
        anio: number,
        mes: number,
        dia: number,
        turno_id: number | null,
        modulo_calendario: CalendarModule,
        motivo_id?: number | null
    ): Observable<Asignacion> {
        const payload: any = {
            agente_id,
            anio,
            mes,
            dia,
            turno_id,
            modulo_calendario,
        };

        if (motivo_id != null) {
            payload.motivo_id = motivo_id;
        }

        return this.http.post<Asignacion>(
            `${this.api}/asignar`,
            payload
        );
    }

    asignarSobretiempo(
        agente_id: number,
        anio: number,
        mes: number,
        dia: number,
        hora_inicio: string,
        hora_fin: string,
        motivo_id?: number | null,
        clase_sobretiempo?: '100' | '50' | '25',
    ): Observable<any> {
        const payload: any = {
            agente_id,
            anio,
            mes,
            dia,
            hora_inicio,
            hora_fin,
        };
        if (motivo_id != null) {
            payload.motivo_id = motivo_id;
        }
        if (clase_sobretiempo) {
            payload.clase_sobretiempo = clase_sobretiempo;
        }
        return this.http.post<any>(
            `${this.api}/sobretiempos/asignar`,
            payload,
        );
    }

    getAsignaciones(anio: number, mes: number, modulo_calendario: CalendarModule): Observable<Asignacion[]> {
        return this.http.get<Asignacion[]>(`${this.api}/mensuales`, {
            params: { anio, mes, modulo_calendario },
        });
    }

    getMensualConsolidado(anio: number, mes: number): Observable<MensualConsolidado> {
        return this.http.get<MensualConsolidado>(`${this.api}/mensuales-consolidado`, {
            params: { anio, mes },
        });
    }

    eliminarDiaTodosCalendarios(agente_id: number, anio: number, mes: number, dia: number): Observable<any> {
        return this.http.post<any>(`${this.api}/eliminar-dia-todos`, {
            agente_id,
            anio,
            mes,
            dia,
        });
    }

    marcarSubsistenciaInvalida(
        agente_id: number,
        anio: number,
        mes: number,
        dia: number,
        invalida: boolean,
        modulo_calendario?: CalendarModule,
        hora_inicio_real?: string,
        hora_fin_real?: string,
    ): Observable<any> {
        const payload: any = {
            agente_id,
            anio,
            mes,
            dia,
            invalida,
        };
        if (modulo_calendario) {
            payload.modulo_calendario = modulo_calendario;
        }
        if (hora_inicio_real) {
            payload.hora_inicio_real = hora_inicio_real;
        }
        if (hora_fin_real) {
            payload.hora_fin_real = hora_fin_real;
        }
        return this.http.post<any>(`${this.api}/subsistencias/invalida`, payload);
    }
}
