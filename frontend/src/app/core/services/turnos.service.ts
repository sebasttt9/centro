import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';
import { CalendarModule, Turno } from '../models/models';

@Injectable({ providedIn: 'root' })
export class TurnosService {
    private api = `${environment.apiUrl}/turnos/`;
    private excelApi = `${environment.apiUrl}/turnos/excel`;

    constructor(private http: HttpClient) { }

    getAll(modulo_calendario?: CalendarModule): Observable<Turno[]> {
        const params = modulo_calendario ? { modulo_calendario } : undefined;
        return this.http.get<Turno[]>(this.api, { params });
    }

    getById(id: number): Observable<Turno> {
        return this.http.get<Turno>(`${this.api}${id}`);
    }

    create(turno: Partial<Turno>): Observable<Turno> {
        return this.http.post<Turno>(this.api, turno);
    }

    update(id: number, turno: Partial<Turno>): Observable<Turno> {
        return this.http.put<Turno>(`${this.api}${id}`, turno);
    }

    delete(id: number): Observable<void> {
        return this.http.delete<void>(`${this.api}${id}`);
    }

    downloadExcelTemplate(): Observable<Blob> {
        return this.http.get(`${this.excelApi}/plantilla`, { responseType: 'blob' });
    }

    importExcel(file: File): Observable<any> {
        const formData = new FormData();
        formData.append('file', file);
        return this.http.post(`${this.excelApi}/importar`, formData);
    }
}
