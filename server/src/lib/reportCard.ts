import PDFDocument from 'pdfkit';

export interface ReportCardPdfData {
  school: { name: string; address?: string | null; city?: string | null; phone?: string | null; email?: string | null; primaryColor: string; motto?: string };
  student: { firstName: string; lastName: string; admissionNumber: string; className: string };
  sessionName: string;
  termName: string;
  results: { subject: string; caScore: number; examScore: number; total: number; grade: string; remark: string }[];
  summary: { average: number; grade: string; remark: string; position: number | null; classSize: number; attendanceRate: number; attendancePresent: number; attendanceTotal: number };
  gradingScale: { grade: string; min: number; remark: string }[];
  generatedAt: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : '0E1F33';
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

export function buildReportCardPdf(data: ReportCardPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const navy = '#0E1F33';
    const lime = '#C6F36B';
    const primary = `#${data.school.primaryColor.replace('#', '')}`;
    const [pr, pg, pb] = hexToRgb(primary);
    const pageWidth = doc.page.width - 84;

    doc.rect(0, 0, doc.page.width, 92).fill(primary);
    doc.rect(0, 92, doc.page.width, 5).fill(lime);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(20).text(data.school.name, 42, 26, { width: pageWidth });
    doc.font('Helvetica').fontSize(9).fillColor('#DDE5EE').text(
      [data.school.address, data.school.city, data.school.phone, data.school.email].filter(Boolean).join('  |  '),
      42,
      54,
      { width: pageWidth },
    );
    doc.fontSize(8).fillColor(lime).text('OFFICIAL REPORT CARD', 42, 72);
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(15).text(`${data.termName}  -  ${data.sessionName}`, 42, 116);
    doc.font('Helvetica').fontSize(9).fillColor('#536273').text(`Generated ${new Date(data.generatedAt).toLocaleString('en-GB')}`, 42, 137);

    // Student details box
    const boxY = 160;
    doc.roundedRect(42, boxY, pageWidth, 66, 8).fillAndStroke('#F4F7F2', '#E1E7DE');
    const col = pageWidth / 3;
    const fields: [string, string][] = [
      ['STUDENT', `${data.student.firstName} ${data.student.lastName}`],
      ['ADMISSION NO.', data.student.admissionNumber],
      ['CLASS', data.student.className],
      ['CLASS TEACHER', ''],
    ];
    fields.slice(0, 3).forEach(([label, value], index) => {
      doc.fillColor('#7A8796').font('Helvetica-Bold').fontSize(7).text(label, 42 + 14 + index * col, boxY + 15, { width: col - 20 });
      doc.fillColor(navy).font('Helvetica-Bold').fontSize(12).text(value, 42 + 14 + index * col, boxY + 29, { width: col - 20 });
    });
    doc.fillColor('#7A8796').font('Helvetica').fontSize(8).text('CA and examination scores are combined with the school grading weights.', 42 + 14, boxY + 48);

    // Results table
    let y = 246;
    const cols = [42, 232, 286, 346, 406, 458, 512];
    const widths = [190, 54, 60, 60, 52, 54, 42];
    const headers = ['SUBJECT', 'CA', 'EXAM', 'TOTAL', 'GRADE', 'REMARK', ''];
    doc.rect(42, y, pageWidth, 24).fill(primary);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
    headers.forEach((h, i) => {
      if (!h) return;
      doc.text(h, cols[i] + 5, y + 8, { width: widths[i] - 8, align: i === 0 ? 'left' : 'center' });
    });
    y += 24;
    data.results.forEach((result, index) => {
      if (y > 720) {
        doc.addPage();
        y = 48;
      }
      if (index % 2 === 0) doc.rect(42, y, pageWidth, 22).fill('#F7F9F6');
      doc.fillColor(navy).font('Helvetica').fontSize(8.5);
      doc.text(result.subject, cols[0] + 5, y + 7, { width: widths[0] - 8, lineBreak: false, ellipsis: true });
      doc.text(String(result.caScore), cols[1] + 5, y + 7, { width: widths[1] - 8, align: 'center' });
      doc.text(String(result.examScore), cols[2] + 5, y + 7, { width: widths[2] - 8, align: 'center' });
      doc.font('Helvetica-Bold').text(String(result.total), cols[3] + 5, y + 7, { width: widths[3] - 8, align: 'center' });
      doc.fillColor(pr + pg + pb > 500 ? navy : primary).text(result.grade, cols[4] + 5, y + 7, { width: widths[4] - 8, align: 'center' });
      doc.fillColor('#536273').font('Helvetica').text(result.remark ?? '', cols[5] + 5, y + 7, { width: widths[5] - 8, lineBreak: false, ellipsis: true });
      y += 22;
    });
    doc.moveTo(42, y).lineTo(42 + pageWidth, y).strokeColor('#DDE4DA').lineWidth(1).stroke();

    // Summary tiles
    y += 18;
    const tiles: [string, string][] = [
      ['AVERAGE', `${data.summary.average}%`],
      ['GRADE', data.summary.grade],
      ['POSITION', data.summary.position ? `${data.summary.position} of ${data.summary.classSize}` : 'N/A'],
      ['ATTENDANCE', `${data.summary.attendanceRate}%`],
    ];
    const tileGap = 10;
    const tileWidth = (pageWidth - tileGap * 3) / 4;
    tiles.forEach(([label, value], index) => {
      const x = 42 + index * (tileWidth + tileGap);
      doc.roundedRect(x, y, tileWidth, 58, 8).fill(index === 0 ? '#0E1F33' : '#F4F7F2');
      doc.fillColor(index === 0 ? '#C6F36B' : '#7A8796').font('Helvetica-Bold').fontSize(7).text(label, x + 12, y + 12, { width: tileWidth - 24 });
      doc.fillColor(index === 0 ? '#FFFFFF' : navy).font('Helvetica-Bold').fontSize(17).text(value, x + 12, y + 27, { width: tileWidth - 24 });
    });
    y += 78;

    doc.fillColor(navy).font('Helvetica-Bold').fontSize(10).text('Teacher / Principal remark', 42, y);
    doc.font('Helvetica').fontSize(9).fillColor('#536273').text(
      `${data.summary.remark}. Attendance: ${data.summary.attendancePresent} of ${data.summary.attendanceTotal} recorded sessions attended or arrived late.`,
      42,
      y + 16,
      { width: pageWidth },
    );
    y += 48;

    doc.fillColor(navy).font('Helvetica-Bold').fontSize(10).text('Grading key', 42, y);
    y += 15;
    const key = data.gradingScale.map((g) => `${g.grade}: ${g.min}+ (${g.remark})`).join('     ');
    doc.font('Helvetica').fontSize(8).fillColor('#536273').text(key, 42, y, { width: pageWidth });
    y += 34;
    doc.moveTo(42, y).lineTo(200, y).strokeColor('#B9C4B5').stroke();
    doc.moveTo(360, y).lineTo(520, y).strokeColor('#B9C4B5').stroke();
    doc.fillColor('#7A8796').fontSize(7.5).text('Class Teacher', 42, y + 5).text('Principal', 360, y + 5);

    doc.fillColor('#9AA5B2').fontSize(7).text('This report card is valid only with officially published results. Generated by THRYVE School Management Platform.', 42, 792, { width: pageWidth, align: 'center' });
    doc.end();
  });
}
