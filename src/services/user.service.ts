import { Injectable } from '@angular/core';

export interface Diagnosis {
  make: string;
  type: string;
  model: string;
  complaint: string;
  tldr: string;
  fullDiagnosis: string;
  date: string;
}

@Injectable({
  providedIn: 'root',
})
export class UserService {
  private readonly DB_KEY = 'virtualTechnicianDiagnoses';

  private getDiagnosesFromStorage(): Diagnosis[] {
    try {
      const diagnosesJson = localStorage.getItem(this.DB_KEY);
      return diagnosesJson ? JSON.parse(diagnosesJson) : [];
    } catch (e) {
      console.error("Failed to parse diagnoses from localStorage", e);
      return [];
    }
  }

  private saveDiagnosesToStorage(diagnoses: Diagnosis[]): void {
    try {
      localStorage.setItem(this.DB_KEY, JSON.stringify(diagnoses));
    } catch (e) {
      console.error("Failed to save diagnoses to localStorage", e);
    }
  }

  saveDiagnosis(diagnosisData: Diagnosis): void {
    const diagnoses = this.getDiagnosesFromStorage();
    // Add to the beginning of the array so newest appears first
    diagnoses.unshift(diagnosisData);
    this.saveDiagnosesToStorage(diagnoses);
  }

  getDiagnoses(): Diagnosis[] {
    return this.getDiagnosesFromStorage();
  }
}
