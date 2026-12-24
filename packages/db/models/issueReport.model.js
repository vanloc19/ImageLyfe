import mongoose from 'mongoose';

const IssueReportSchema = new mongoose.Schema(
  {
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: ['ui', 'feature', 'account', 'performance', 'other'],
      default: 'other',
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    pageUrl: {
      type: String,
      default: '',
      maxlength: 500,
    },
    userAgent: {
      type: String,
      default: '',
      maxlength: 300,
    },
    status: {
      type: String,
      enum: ['open', 'reviewed', 'resolved'],
      default: 'open',
    },
  },
  { timestamps: true }
);

export default mongoose.model('IssueReport', IssueReportSchema, 'issue_reports');
