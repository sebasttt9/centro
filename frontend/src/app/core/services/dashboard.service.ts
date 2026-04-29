import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';
import { DashboardMetricasOperativasResponse } from '../models/models';

@Injectable({ providedIn: 'root' })
export class DashboardService {
    private api = `${environment.apiUrl}/dashboard`;
    private horasApi = `${environment.apiUrl}/horas`;
    private acumuladoApi = `${environment.apiUrl}/acumulado-anual`;

    constructor(private http: HttpClient) { }

    getResumenMensual(anio?: number, mes?: number): Observable<any> {
        const params: any = {};
        if (anio != null) params.anio = anio;
        if (mes != null) params.mes = mes;
        return this.http.get(`${this.api}/resumen-mensual`, { params });
    }

    getRankingNocturnas(anio?: number, mes?: number, moduloCalendario?: string | null): Observable<any> {
        const params: any = {};
        if (anio != null) params.anio = anio;
        if (mes != null) params.mes = mes;
        if (moduloCalendario) params.modulo_calendario = moduloCalendario;
        return this.http.get(`${this.api}/ranking-nocturnas`, { params });
    }

    getRankingTurnos(anio?: number, mes?: number, moduloCalendario?: string | null): Observable<any> {
        const params: any = {};
        if (anio != null) params.anio = anio;
        if (mes != null) params.mes = mes;
        if (moduloCalendario) params.modulo_calendario = moduloCalendario;
        return this.http.get(`${this.api}/ranking-turnos`, { params });
    }

    getRankingModulos(anio?: number, mes?: number): Observable<any> {
        const params: any = {};
        if (anio != null) params.anio = anio;
        if (mes != null) params.mes = mes;
        return this.http.get(`${this.api}/ranking-modulos`, { params });
    }

    getNotificaciones(): Observable<any> {
        return this.http.get(`${this.api}/notificaciones`);
    }

    getComparativoMensual(anio?: number, moduloCalendario?: string | null): Observable<any> {
        const params: any = {};
        if (anio != null) params.anio = anio;
        if (moduloCalendario) params.modulo_calendario = moduloCalendario;
        return this.http.get(`${this.api}/comparativo-mensual`, { params });
    }

    getComparativoDiario(anio: number, mes: number, moduloCalendario?: string | null): Observable<any> {
        const params: any = { anio, mes };
        if (moduloCalendario) params.modulo_calendario = moduloCalendario;
        return this.http.get(`${this.api}/comparativo-diario`, { params });
    }

    getAcumuladoAnual(anio?: number): Observable<any> {
        const params: any = {};
        if (anio != null) {
            params.anio = anio;
        }
        return this.http.get(`${this.api}/acumulado-anual`, { params });
    }

    getMetricasOperativas(anio: number, mes: number): Observable<DashboardMetricasOperativasResponse> {
        const params: any = { anio, mes };
        return this.http.get<DashboardMetricasOperativasResponse>(`${this.api}/metricas-operativas`, { params });
    }

    getOperadoresMasCambios(anio?: number, mes?: number): Observable<any> {
        const params: any = {};
        if (anio != null) params.anio = anio;
        if (mes != null) params.mes = mes;
        return this.http.get(`${this.api}/operadores-mas-cambios`, { params });
    }

    getOperadoresMasCambiosEmpresa(anio?: number, mes?: number): Observable<any> {
        const params: any = {};
        if (anio != null) params.anio = anio;
        if (mes != null) params.mes = mes;
        return this.http.get(`${this.api}/operadores-mas-cambios-empresa`, { params });
    }

    recalcularHoras(anio?: number, mes?: number): Observable<any> {
        const params: any = {};
        if (anio != null) {
            params.anio = anio;
        }
        if (mes != null) {
            params.mes = mes;
        }
        return this.http.post(`${this.horasApi}/recalcular-todas`, null, { params });
    }

    recalcularAcumuladoAnual(anio?: number): Observable<any> {
        const params: any = {};
        if (anio != null) {
            params.anio = anio;
        }
        return this.http.post(`${this.acumuladoApi}/recalcular`, null, { params });
    }
}
