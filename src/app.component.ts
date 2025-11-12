import { Component, ChangeDetectionStrategy, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { GeminiService } from './services/gemini.service';
import { UserService, Diagnosis } from './services/user.service';
import { GenerateContentResponse } from '@google/genai';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
  private geminiService = inject(GeminiService);
  private userService = inject(UserService);

  currentView = signal<'form' | 'history'>('form');

  // Form State
  make = signal('');
  type = signal('');
  model = signal('');
  complaint = signal('');
  yearsOwned = signal('');

  // UI/Response State
  isLoading = signal(false);
  diagnosisResponse = signal<string | null>(null);
  tldr = signal<string | null>(null);
  fullDiagnosis = signal<string | null>(null);
  isExpanded = signal(false);
  error = signal<string | null>(null);
  showResponseCard = signal(false);
  wasJustSaved = signal(false);

  // Follow-up State
  followUpQuestion = signal<string | null>(null);
  followUpAnswer = signal('');

  // History State
  savedDiagnoses = signal<Diagnosis[]>([]);
  selectedDiagnosisIndex = signal<number | null>(null);

  printDiagnosis(): void {
    if (!this.tldr() && !this.fullDiagnosis()) {
      return;
    }

    const printContent = `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Appliance Diagnosis Report</title>
        <style>
          body { font-family: 'Roboto', sans-serif; line-height: 1.6; color: #333; }
          @media print {
             body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          }
          .container { max-width: 800px; margin: 0 auto; padding: 20px; }
          h1, h2, h3 { color: #1a202c; }
          h1 { font-size: 24px; text-align: center; margin-bottom: 20px; border-bottom: 2px solid #e2e8f0; padding-bottom: 10px; }
          h2 { font-size: 20px; color: #b91c1c; } /* red-700 */
          h3 { font-size: 16px; margin-top: 24px; border-bottom: 1px solid #cbd5e0; padding-bottom: 4px;}
          .header-info { text-align: center; margin-bottom: 20px; font-size: 14px; color: #4a5568; }
          .section { margin-bottom: 20px; }
          .tldr-section { background-color: #f7fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; }
          ul { list-style-position: inside; padding-left: 0; }
          li { margin-bottom: 8px; }
          a { color: #2563eb; text-decoration: none; }
          strong { font-weight: 500; }
          .footer { margin-top: 30px; text-align: center; font-size: 12px; color: #718096; border-top: 1px solid #e2e8f0; padding-top: 10px; }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Metro TV & Appliance<br><span style="font-size: 20px; color: #b91c1c;">Virtual Technician Report</span></h1>
          <div class="header-info">
            <strong>Date:</strong> ${new Date().toLocaleDateString()} <br>
            <strong>Appliance:</strong> ${this.make()} ${this.type()} ${this.model() ? `(${this.model()})` : ''} <br>
            <strong>Complaint:</strong> ${this.complaint()}
          </div>
          
          <div class="section">
            ${this.tldr() ? `<div class="tldr-section"><h3>Diagnosis Summary</h3>${this.tldr()}</div>` : ''}
          </div>

          <div class="section">
            ${this.fullDiagnosis() ? `<div>${this.fullDiagnosis()}</div>` : ''}
          </div>

          <div class="footer">
            Disclaimer: This is a preliminary analysis and not a substitute for a professional inspection.
          </div>
        </div>
      </body>
      </html>
    `;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(printContent);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
          printWindow.print();
      }, 500);
    }
  }
  
  private markdownToHtml(text: string): string {
    if (!text) return '';
    
    let html = '';
    let inList = false;

    const lines = text.split('\n').filter(line => line.trim() !== '');

    for (const line of lines) {
        let processedLine = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

        if (processedLine.startsWith('### ')) {
            if (inList) {
                html += '</ul>';
                inList = false;
            }
            html += `<h3 class="text-lg font-semibold mt-6 mb-2 text-gray-800">${processedLine.substring(4).trim()}</h3>`;
        } else if (processedLine.startsWith('* ')) {
            if (!inList) {
                html += '<ul class="list-disc pl-6 space-y-2 text-gray-700">';
                inList = true;
            }
            processedLine = processedLine.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-blue-600 hover:underline">$1</a>');
            html += `<li>${processedLine.substring(2).trim()}</li>`;
        } else {
            if (inList) {
                html += '</ul>';
                inList = false;
            }
            html += `<p class="mb-3 text-gray-700 leading-relaxed">${processedLine}</p>`;
        }
    }

    if (inList) {
        html += '</ul>';
    }

    return html;
  }
  
  private parseAndSetDiagnosis(responseText: string): void {
    const tldrMarker = '---TLDR---';
    const fullMarker = '---FULL---';

    let rawTldr = '';
    let rawFull = '';

    if (responseText.includes(tldrMarker) && responseText.includes(fullMarker)) {
        rawTldr = responseText.split(tldrMarker)[1]?.split(fullMarker)[0] ?? '';
        rawFull = responseText.split(fullMarker)[1] ?? '';
    } else {
        rawFull = responseText;
    }

    this.tldr.set(this.markdownToHtml(rawTldr));
    this.fullDiagnosis.set(this.markdownToHtml(rawFull));

    this.diagnosisResponse.set(rawTldr || rawFull);
    this.followUpQuestion.set(null);
  }

  private async handleGeminiResponse(response: GenerateContentResponse): Promise<void> {
    const responseText = response.text;
    let potentialJson = responseText.trim();
    
    const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
    let sourcesMarkdown = '';
    if (sources && sources.length > 0) {
      sourcesMarkdown = '\n### Recommended Videos & Part Sources\nThis diagnosis is a starting point. Further research is recommended.\n';
      sourcesMarkdown += sources.map(source => `* [${source.web?.title || source.web?.uri}](${source.web?.uri})`).join('\n');
    }
    
    const finalResponseText = responseText + sourcesMarkdown;
    
    const jsonBlockMatch = potentialJson.match(/```json\n([\s\S]*?)\n```/);
    if (jsonBlockMatch && jsonBlockMatch[1]) {
      potentialJson = jsonBlockMatch[1];
    }

    try {
      const parsed = JSON.parse(potentialJson);
      if (parsed.followUpQuestion && typeof parsed.followUpQuestion === 'string') {
        this.followUpQuestion.set(parsed.followUpQuestion);
        this.diagnosisResponse.set(null);
        this.showResponseCard.set(true);
      } else {
        this.parseAndSetDiagnosis(finalResponseText);
        this.showResponseCard.set(true);
      }
    } catch (e) {
      this.parseAndSetDiagnosis(finalResponseText);
      this.showResponseCard.set(true);
    }
  }
  
  startNewDiagnosis(): void {
    this.clearForm();
    this.currentView.set('form');
  }
  
  clearForm(): void {
    this.make.set('');
    this.type.set('');
    this.model.set('');
    this.complaint.set('');
    this.yearsOwned.set('');
    this.diagnosisResponse.set(null);
    this.tldr.set(null);
    this.fullDiagnosis.set(null);
    this.isExpanded.set(false);
    this.error.set(null);
    this.showResponseCard.set(false);
    this.isLoading.set(false);
    this.followUpQuestion.set(null);
    this.followUpAnswer.set('');
    this.wasJustSaved.set(false);
    this.geminiService.chat = null;
  }

  async getDiagnosis(): Promise<void> {
    if (!this.complaint().trim()) {
      this.error.set('Please describe the problem with your appliance.');
      this.showResponseCard.set(true);
      return;
    }

    this.isLoading.set(true);
    this.error.set(null);
    this.diagnosisResponse.set(null);
    this.tldr.set(null);
    this.fullDiagnosis.set(null);
    this.isExpanded.set(false);
    this.followUpQuestion.set(null);
    this.showResponseCard.set(false);
    this.wasJustSaved.set(false);
    this.geminiService.chat = null;

    const make = this.make();
    const type = this.type();
    const model = this.model();
    const complaint = this.complaint();
    const yearsOwned = this.yearsOwned();
    
    let prompt = `Appliance: ${type || 'Unknown'}. Complaint: ${complaint}.`;
    if(make) prompt += ` Make: ${make}.`;
    if(model) prompt += ` Model: ${model}.`;
    if(yearsOwned) {
        if(yearsOwned === 'Yes, under 1 year') {
            prompt += ' Age: Under 1 year.';
        } else {
            prompt += ` Age: ${yearsOwned}.`;
        }
    }

    try {
      const result = await this.geminiService.sendMessage(prompt);
      await this.handleGeminiResponse(result);
    } catch (e: unknown) {
      const errorMessage = e instanceof Error ? e.message : 'An unknown error occurred.';
      this.error.set(`An error occurred while communicating with the diagnostic service: ${errorMessage}`);
      this.showResponseCard.set(true);
    } finally {
      this.isLoading.set(false);
    }
  }

  async submitFollowUp(): Promise<void> {
    if (!this.followUpAnswer().trim()) {
      return;
    }
    
    this.isLoading.set(true);
    this.error.set(null);
    
    try {
      const result = await this.geminiService.sendMessage(this.followUpAnswer());
      this.followUpAnswer.set('');
      await this.handleGeminiResponse(result);
    } catch (e: unknown) {
      const errorMessage = e instanceof Error ? e.message : 'An unknown error occurred.';
      this.error.set(`An error occurred while communicating with the diagnostic service: ${errorMessage}`);
    } finally {
      this.isLoading.set(false);
    }
  }
  
  saveCurrentDiagnosis(): void {
    if (this.diagnosisResponse()) {
      const diagnosisData: Diagnosis = {
        make: this.make(),
        type: this.type(),
        model: this.model(),
        complaint: this.complaint(),
        tldr: this.tldr() || '',
        fullDiagnosis: this.fullDiagnosis() || '',
        date: new Date().toLocaleDateString()
      };
      this.userService.saveDiagnosis(diagnosisData);
      this.wasJustSaved.set(true);
    }
  }
  
  switchToFormView(): void {
    if (this.currentView() === 'history') {
      this.clearForm();
    }
    this.currentView.set('form');
    this.selectedDiagnosisIndex.set(null);
  }
  
  switchToHistoryView(): void {
    this.savedDiagnoses.set(this.userService.getDiagnoses());
    this.currentView.set('history');
    this.showResponseCard.set(false);
    this.error.set(null);
    this.isLoading.set(false);
  }
  
  toggleSavedDiagnosis(index: number): void {
    if (this.selectedDiagnosisIndex() === index) {
      this.selectedDiagnosisIndex.set(null);
    } else {
      this.selectedDiagnosisIndex.set(index);
    }
  }
}