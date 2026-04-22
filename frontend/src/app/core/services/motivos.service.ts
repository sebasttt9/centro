import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';
import { Motivo } from '../models/models';

@Injectable({ providedIn: 'root' })
export class MotivosService {
    private api = `${environment.apiUrl}/motivos/`;

    constructor(private http: HttpClient) { }

    getAll(): Observable<Motivo[]> {
        return this.http.get<Motivo[]>(this.api);
    }

    getById(id: number): Observable<Motivo> {
        return this.http.get<Motivo>(`${this.api}/${id}`);
    }

    create(motivo: Partial<Motivo>): Observable<Motivo> {
        return this.http.post<Motivo>(this.api, motivo);
    }

    update(id: number, motivo: Partial<Motivo>): Observable<Motivo> {
        return this.http.put<Motivo>(`${this.api}/${id}`, motivo);
    }

    delete(id: number): Observable<void> {
        return this.http.delete<void>(`${this.api}/${id}`);
    }
}
