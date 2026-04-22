import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AsignacionCalendario, CalendarModule, ShiftClass } from '../models/models';

export interface CrearAsignacionCalendarioPayload {
    agente_id: number;
    modulo_calendario: CalendarModule;
    clase_turno?: ShiftClass;
    fecha_inicio?: string;
    fecha_fin?: string;
    activo?: boolean;
}

@Injectable({ providedIn: 'root' })
export class AsignacionesCalendarioService {
    private api = `${environment.apiUrl}/asignaciones-calendario/`;

    constructor(private http: HttpClient) { }

    create(payload: CrearAsignacionCalendarioPayload): Observable<AsignacionCalendario> {
        return this.http.post<AsignacionCalendario>(this.api, payload);
    }

    getActivas(modulo_calendario: CalendarModule, anio?: number, mes?: number): Observable<AsignacionCalendario[]> {
        const params: any = {
            modulo_calendario,
            solo_activas: true,
        };
        if (anio != null && mes != null) {
            params.anio = anio;
            params.mes = mes;
        }

        return this.http.get<AsignacionCalendario[]>(this.api, {
            params,
        });
    }

    getByAgente(agenteId: number): Observable<AsignacionCalendario[]> {
        return this.http.get<AsignacionCalendario[]>(this.api, {
            params: {
                agente_id: agenteId,
                solo_activas: true,
            } as any,
        });
    }

    desasignarPorMes(
        agenteId: number,
        modulo: CalendarModule,
        anio: number,
        mes: number,
        options?: { eliminarBase?: boolean; resetHistorico?: boolean },
    ): Observable<any> {
        return this.http.delete<any>(`${this.api}desasignar`, {
            params: {
                agente_id: agenteId,
                modulo_calendario: modulo,
                anio,
                mes,
                eliminar_base: options?.eliminarBase ? 'true' : 'false',
                reset_historico: options?.resetHistorico ? 'true' : 'false',
            } as any,
        });
    }

    resetOperativo(): Observable<any> {
        return this.http.post<any>(`${this.api}reset-operativo`, {});
    }
}
