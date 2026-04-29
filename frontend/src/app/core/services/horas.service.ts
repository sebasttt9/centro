import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';
import { CalendarModule, HorasMensuales } from '../models/models';

export interface BulkAsignarTurnoPayload {
    agente_id: number;
    anio: number;
    mes: number;
    dia: number;
    turno_id: number;
    modulo_calendario: CalendarModule;
}

@Injectable({ providedIn: 'root' })
export class HorasService {
    private api = `${environment.apiUrl}/horas/`;
    private excelApi = `${environment.apiUrl}/horas/excel`;

    constructor(private http: HttpClient) { }

    asignarTurno(hora: Partial<HorasMensuales>): Observable<HorasMensuales> {
        return this.http.post<HorasMensuales>(`${this.api}asignar`, hora);
    }

    getHorasMensuales(anio: number, mes: number, modulo_calendario?: CalendarModule): Observable<HorasMensuales[]> {
        const modulo = modulo_calendario ? `&modulo_calendario=${modulo_calendario}` : '';
        return this.http.get<HorasMensuales[]>(`${this.api}mensuales?anio=${anio}&mes=${mes}${modulo}`);
    }

    bulkAsignarTurnos(payload: BulkAsignarTurnoPayload[]): Observable<any[]> {
        return this.http.post<any[]>(`${this.api}bulk-asignar`, payload);
    }

    getById(id: number): Observable<HorasMensuales> {
        return this.http.get<HorasMensuales>(`${this.api}/${id}`);
    }

    create(horas: Partial<HorasMensuales>): Observable<HorasMensuales> {
        return this.http.post<HorasMensuales>(this.api, horas);
    }

    update(id: number, horas: Partial<HorasMensuales>): Observable<HorasMensuales> {
        return this.http.put<HorasMensuales>(`${this.api}/${id}`, horas);
    }

    delete(id: number): Observable<void> {
        return this.http.delete<void>(`${this.api}/${id}`);
    }

    downloadExcelTemplate(): Observable<Blob> {
        return this.http.get(`${this.excelApi}/plantilla`, { responseType: 'blob' });
    }

    importExcel(file: File): Observable<any> {
        const fd = new FormData();
        fd.append('file', file);
        return this.http.post(`${this.excelApi}/importar`, fd);
    }
}
