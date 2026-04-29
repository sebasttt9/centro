import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';
import { Agente } from '../models/models';

@Injectable({ providedIn: 'root' })
export class AgentesService {
    private api = `${environment.apiUrl}/agentes/`;
    private excelApi = `${environment.apiUrl}/agentes/excel`;

    constructor(private http: HttpClient) { }

    getAll(): Observable<Agente[]> {
        return this.http.get<Agente[]>(this.api);
    }

    getById(id: number): Observable<Agente> {
        return this.http.get<Agente>(`${this.api}${id}`);
    }

    create(agente: Partial<Agente>): Observable<Agente> {
        return this.http.post<Agente>(this.api, agente);
    }

    update(id: number, agente: Partial<Agente>): Observable<Agente> {
        return this.http.put<Agente>(`${this.api}${id}`, agente);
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
