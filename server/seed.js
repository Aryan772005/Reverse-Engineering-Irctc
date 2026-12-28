'use strict';

const { getDb, withTransaction } = require('./db');
const { hashPassword } = require('./auth');
const { calculateFare } = require('./pricing');

const STATIONS = [
  { code: 'NDLS', name: 'New Delhi', city: 'New Delhi', state: 'Delhi', zone: 'NR' },
  { code: 'NZM', name: 'Hazrat Nizamuddin', city: 'New Delhi', state: 'Delhi', zone: 'NR' },
  { code: 'MMCT', name: 'Mumbai Central', city: 'Mumbai', state: 'Maharashtra', zone: 'WR' },
  { code: 'CSMT', name: 'Chhatrapati Shivaji Maharaj Terminus', city: 'Mumbai', state: 'Maharashtra', zone: 'CR' },
  { code: 'BDTS', name: 'Bandra Terminus', city: 'Mumbai', state: 'Maharashtra', zone: 'WR' },
  { code: 'HWH', name: 'Howrah Jn', city: 'Kolkata', state: 'West Bengal', zone: 'ER' },
  { code: 'MAS', name: 'MGR Chennai Central', city: 'Chennai', state: 'Tamil Nadu', zone: 'SR' },
  { code: 'SBC', name: 'KSR Bengaluru City Jn', city: 'Bengaluru', state: 'Karnataka', zone: 'SWR' },
  { code: 'SC', name: 'Secunderabad Jn', city: 'Hyderabad', state: 'Telangana', zone: 'SCR' },
  { code: 'ADI', name: 'Ahmedabad Jn', city: 'Ahmedabad', state: 'Gujarat', zone: 'WR' },
  { code: 'BRC', name: 'Vadodara Jn', city: 'Vadodara', state: 'Gujarat', zone: 'WR' },
  { code: 'ST', name: 'Surat', city: 'Surat', state: 'Gujarat', zone: 'WR' },
  { code: 'KOTA', name: 'Kota Jn', city: 'Kota', state: 'Rajasthan', zone: 'WCR' },
  { code: 'JP', name: 'Jaipur Jn', city: 'Jaipur', state: 'Rajasthan', zone: 'NWR' },
  { code: 'AII', name: 'Ajmer Jn', city: 'Ajmer', state: 'Rajasthan', zone: 'NWR' },
  { code: 'CNB', name: 'Kanpur Central', city: 'Kanpur', state: 'Uttar Pradesh', zone: 'NCR' },
  { code: 'PRYJ', name: 'Prayagraj Jn', city: 'Prayagraj', state: 'Uttar Pradesh', zone: 'NCR' },
  { code: 'BSB', name: 'Varanasi Jn', city: 'Varanasi', state: 'Uttar Pradesh', zone: 'NR' },
  { code: 'LKO', name: 'Lucknow NR', city: 'Lucknow', state: 'Uttar Pradesh', zone: 'NR' },
  { code: 'PNBE', name: 'Patna Jn', city: 'Patna', state: 'Bihar', zone: 'ECR' },
  { code: 'DDU', name: 'Pt. DD Upadhyaya Jn', city: 'Mughalsarai', state: 'Uttar Pradesh', zone: 'ECR' },
  { code: 'DHN', name: 'Dhanbad Jn', city: 'Dhanbad', state: 'Jharkhand', zone: 'ECR' },
  { code: 'GHY', name: 'Guwahati', city: 'Guwahati', state: 'Assam', zone: 'NFR' },
  { code: 'NJP', name: 'New Jalpaiguri', city: 'Siliguri', state: 'West Bengal', zone: 'NFR' },
  { code: 'AGC', name: 'Agra Cantt', city: 'Agra', state: 'Uttar Pradesh', zone: 'NCR' },
  { code: 'GWL', name: 'Gwalior Jn', city: 'Gwalior', state: 'Madhya Pradesh', zone: 'NCR' },
  { code: 'VGLJ', name: 'Virangana Lakshmibai Jhansi', city: 'Jhansi', state: 'Uttar Pradesh', zone: 'NCR' },
  { code: 'BPL', name: 'Bhopal Jn', city: 'Bhopal', state: 'Madhya Pradesh', zone: 'WCR' },
  { code: 'RKMP', name: 'Rani Kamalapati', city: 'Bhopal', state: 'Madhya Pradesh', zone: 'WCR' },
  { code: 'NGP', name: 'Nagpur Jn', city: 'Nagpur', state: 'Maharashtra', zone: 'CR' },
  { code: 'PUNE', name: 'Pune Jn', city: 'Pune', state: 'Maharashtra', zone: 'CR' },
  { code: 'RTM', name: 'Ratlam Jn', city: 'Ratlam', state: 'Madhya Pradesh', zone: 'WR' },
  { code: 'BZA', name: 'Vijayawada Jn', city: 'Vijayawada', state: 'Andhra Pradesh', zone: 'SCR' },
  { code: 'ASR', name: 'Amritsar Jn', city: 'Amritsar', state: 'Punjab', zone: 'NR' },
  { code: 'CDG', name: 'Chandigarh Jn', city: 'Chandigarh', state: 'Chandigarh', zone: 'NR' },
  { code: 'PURI', name: 'Puri', city: 'Puri', state: 'Odisha', zone: 'ECoR' },
  { code: 'KPD', name: 'Katpadi Jn', city: 'Vellore', state: 'Tamil Nadu', zone: 'SR' },
  { code: 'MYS', name: 'Mysuru Jn', city: 'Mysuru', state: 'Karnataka', zone: 'SWR' },
];

const CLASS_TEMPLATES = {
  rajdhani: [
    { class_code: '3A', coaches: 10, seats_per_coach: 72, coach_prefix: 'B', base_rate_per_km: 1.52, min_fare: 500, reservation_charge: 40, superfast_charge: 45, catering_charge: 280 },
    { class_code: '2A', coaches: 4, seats_per_coach: 52, coach_prefix: 'A', base_rate_per_km: 2.15, min_fare: 750, reservation_charge: 50, superfast_charge: 45, catering_charge: 320 },
    { class_code: '1A', coaches: 2, seats_per_coach: 24, coach_prefix: 'H', base_rate_per_km: 3.55, min_fare: 1200, reservation_charge: 60, superfast_charge: 75, catering_charge: 410 },
  ],
  vande: [
    { class_code: 'CC', coaches: 14, seats_per_coach: 78, coach_prefix: 'C', base_rate_per_km: 1.68, min_fare: 420, reservation_charge: 40, superfast_charge: 45, catering_charge: 220 },
    { class_code: 'EC', coaches: 2, seats_per_coach: 52, coach_prefix: 'E', base_rate_per_km: 3.15, min_fare: 880, reservation_charge: 60, superfast_charge: 75, catering_charge: 310 },
  ],
  shatabdi: [
    { class_code: 'CC', coaches: 12, seats_per_coach: 78, coach_prefix: 'C', base_rate_per_km: 1.52, min_fare: 360, reservation_charge: 40, superfast_charge: 45, catering_charge: 195 },
    { class_code: 'EC', coaches: 2, seats_per_coach: 52, coach_prefix: 'E', base_rate_per_km: 2.85, min_fare: 760, reservation_charge: 60, superfast_charge: 75, catering_charge: 280 },
  ],
  superfast: [
    { class_code: 'SL', coaches: 8, seats_per_coach: 72, coach_prefix: 'S', base_rate_per_km: 0.62, min_fare: 165, reservation_charge: 20, superfast_charge: 30, catering_charge: 0 },
    { class_code: '3E', coaches: 2, seats_per_coach: 83, coach_prefix: 'M', base_rate_per_km: 1.18, min_fare: 350, reservation_charge: 40, superfast_charge: 45, catering_charge: 0 },
    { class_code: '3A', coaches: 5, seats_per_coach: 72, coach_prefix: 'B', base_rate_per_km: 1.32, min_fare: 420, reservation_charge: 40, superfast_charge: 45, catering_charge: 0 },
    { class_code: '2A', coaches: 2, seats_per_coach: 52, coach_prefix: 'A', base_rate_per_km: 1.88, min_fare: 620, reservation_charge: 50, superfast_charge: 45, catering_charge: 0 },
    { class_code: '1A', coaches: 1, seats_per_coach: 24, coach_prefix: 'H', base_rate_per_km: 3.15, min_fare: 1050, reservation_charge: 60, superfast_charge: 75, catering_charge: 0 },
  ],
  express: [
    { class_code: '2S', coaches: 2, seats_per_coach: 108, coach_prefix: 'D', base_rate_per_km: 0.34, min_fare: 65, reservation_charge: 15, superfast_charge: 0, catering_charge: 0 },
    { class_code: 'SL', coaches: 10, seats_per_coach: 72, coach_prefix: 'S', base_rate_per_km: 0.56, min_fare: 145, reservation_charge: 20, superfast_charge: 0, catering_charge: 0 },
    { class_code: '3A', coaches: 4, seats_per_coach: 72, coach_prefix: 'B', base_rate_per_km: 1.24, min_fare: 380, reservation_charge: 40, superfast_charge: 0, catering_charge: 0 },
    { class_code: '2A', coaches: 2, seats_per_coach: 52, coach_prefix: 'A', base_rate_per_km: 1.76, min_fare: 580, reservation_charge: 50, superfast_charge: 0, catering_charge: 0 },
  ],
  duronto: [
    { class_code: 'SL', coaches: 6, seats_per_coach: 72, coach_prefix: 'S', base_rate_per_km: 0.68, min_fare: 210, reservation_charge: 20, superfast_charge: 45, catering_charge: 160 },
    { class_code: '3A', coaches: 6, seats_per_coach: 72, coach_prefix: 'B', base_rate_per_km: 1.45, min_fare: 480, reservation_charge: 40, superfast_charge: 45, catering_charge: 240 },
    { class_code: '2A', coaches: 2, seats_per_coach: 52, coach_prefix: 'A', base_rate_per_km: 2.04, min_fare: 700, reservation_charge: 50, superfast_charge: 45, catering_charge: 290 },
    { class_code: '1A', coaches: 1, seats_per_coach: 24, coach_prefix: 'H', base_rate_per_km: 3.40, min_fare: 1150, reservation_charge: 60, superfast_charge: 75, catering_charge: 380 },
  ],
};

// Stop format: [station_code, arr, dep, halt_min, day_num, dist_km, platform]
const TRAINS = [
  {
    number: '12952', name: 'MUMBAI TEJAS RAJDHANI', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 89, template: 'rajdhani',
    stops: [
      ['NDLS', '--:--', '16:55', 0, 1, 0, '3'],
      ['KOTA', '21:30', '21:40', 10, 1, 465, '1'],
      ['RTM', '00:25', '00:28', 3, 2, 731, '4'],
      ['BRC', '03:40', '03:50', 10, 2, 992, '2'],
      ['ST', '05:13', '05:18', 5, 2, 1121, '1'],
      ['MMCT', '08:35', '--:--', 0, 2, 1384, '1'],
    ],
  },
  {
    number: '12951', name: 'NDLS TEJAS RAJDHANI', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 89, template: 'rajdhani',
    stops: [
      ['MMCT', '--:--', '17:00', 0, 1, 0, '1'],
      ['ST', '19:43', '19:48', 5, 1, 263, '2'],
      ['BRC', '21:06', '21:16', 10, 1, 392, '1'],
      ['RTM', '00:25', '00:28', 3, 2, 653, '5'],
      ['KOTA', '03:15', '03:25', 10, 2, 919, '2'],
      ['NDLS', '08:32', '--:--', 0, 2, 1384, '3'],
    ],
  },
  {
    number: '12954', name: 'AK TEJAS RAJDHANI EX', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 82, template: 'rajdhani',
    stops: [
      ['NZM', '--:--', '17:15', 0, 1, 0, '2'],
      ['KOTA', '22:10', '22:20', 10, 1, 458, '1'],
      ['RTM', '01:20', '01:25', 5, 2, 724, '4'],
      ['BRC', '04:50', '05:00', 10, 2, 985, '2'],
      ['ST', '06:28', '06:33', 5, 2, 1114, '1'],
      ['MMCT', '10:05', '--:--', 0, 2, 1377, '4'],
    ],
  },
  {
    number: '12953', name: 'AUGUST KRANTI RAJ EXP', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 82, template: 'rajdhani',
    stops: [
      ['MMCT', '--:--', '17:10', 0, 1, 0, '3'],
      ['ST', '20:10', '20:15', 5, 1, 263, '1'],
      ['BRC', '21:40', '21:50', 10, 1, 392, '2'],
      ['RTM', '01:10', '01:15', 5, 2, 653, '5'],
      ['KOTA', '04:15', '04:25', 10, 2, 919, '1'],
      ['NZM', '09:43', '--:--', 0, 2, 1377, '4'],
    ],
  },
  {
    number: '12904', name: 'GOLDEN TEMPLE MAIL', type: 'Superfast', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 61, template: 'superfast',
    stops: [
      ['ASR', '--:--', '18:55', 0, 1, 0, '1'],
      ['NZM', '04:00', '04:15', 15, 2, 455, '6'],
      ['KOTA', '10:35', '10:45', 10, 2, 913, '1'],
      ['RTM', '14:25', '14:30', 5, 2, 1179, '4'],
      ['BRC', '18:10', '18:20', 10, 2, 1440, '3'],
      ['ST', '19:52', '19:57', 5, 2, 1569, '2'],
      ['MMCT', '23:35', '--:--', 0, 2, 1832, '5'],
    ],
  },
  {
    number: '12903', name: 'GOLDEN TEMPLE MAIL', type: 'Superfast', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 61, template: 'superfast',
    stops: [
      ['MMCT', '--:--', '18:45', 0, 1, 0, '2'],
      ['ST', '22:18', '22:23', 5, 1, 263, '1'],
      ['BRC', '23:52', '00:02', 10, 2, 392, '2'],
      ['RTM', '03:25', '03:30', 5, 2, 653, '5'],
      ['KOTA', '07:10', '07:20', 10, 2, 919, '3'],
      ['NZM', '14:05', '14:20', 15, 2, 1377, '4'],
      ['ASR', '23:45', '--:--', 0, 2, 1832, '2'],
    ],
  },
  {
    number: '12302', name: 'HOWRAH RAJDHANI', type: 'Rajdhani', run_days: '1,2,3,4,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 85, template: 'rajdhani',
    stops: [
      ['NDLS', '--:--', '16:50', 0, 1, 0, '9'],
      ['CNB', '21:32', '21:37', 5, 1, 440, '1'],
      ['PRYJ', '23:43', '23:45', 2, 1, 634, '1'],
      ['DDU', '01:55', '02:05', 10, 2, 787, '2'],
      ['DHN', '06:33', '06:38', 5, 2, 1188, '3'],
      ['HWH', '09:55', '--:--', 0, 2, 1451, '9'],
    ],
  },
  {
    number: '12301', name: 'NDLS RAJDHANI EXP', type: 'Rajdhani', run_days: '1,2,3,4,5,6', pantry: 1, catering_included: 1, avg_speed_kmph: 85, template: 'rajdhani',
    stops: [
      ['HWH', '--:--', '16:50', 0, 1, 0, '9'],
      ['DHN', '19:55', '20:00', 5, 1, 263, '2'],
      ['DDU', '00:45', '00:55', 10, 2, 664, '5'],
      ['PRYJ', '02:45', '02:47', 2, 2, 817, '4'],
      ['CNB', '04:50', '04:55', 5, 2, 1011, '6'],
      ['NDLS', '10:05', '--:--', 0, 2, 1451, '16'],
    ],
  },
  {
    number: '22436', name: 'VANDE BHARAT EXP', type: 'Vande Bharat', run_days: '1,2,3,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 95, template: 'vande',
    stops: [
      ['NDLS', '--:--', '06:00', 0, 1, 0, '16'],
      ['CNB', '10:08', '10:10', 2, 1, 440, '1'],
      ['PRYJ', '12:08', '12:10', 2, 1, 634, '1'],
      ['BSB', '14:00', '--:--', 0, 1, 759, '1'],
    ],
  },
  {
    number: '22435', name: 'VANDE BHARAT EXP', type: 'Vande Bharat', run_days: '1,2,3,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 95, template: 'vande',
    stops: [
      ['BSB', '--:--', '15:00', 0, 1, 0, '1'],
      ['PRYJ', '16:30', '16:32', 2, 1, 125, '1'],
      ['CNB', '18:30', '18:32', 2, 1, 319, '2'],
      ['NDLS', '23:00', '--:--', 0, 1, 759, '16'],
    ],
  },
  {
    number: '12394', name: 'SAMPOORNA KRANTI', type: 'Superfast', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 74, template: 'superfast',
    stops: [
      ['NDLS', '--:--', '17:30', 0, 1, 0, '14'],
      ['CNB', '22:22', '22:27', 5, 1, 440, '3'],
      ['PRYJ', '00:50', '00:55', 5, 2, 634, '2'],
      ['DDU', '03:18', '03:28', 10, 2, 787, '1'],
      ['PNBE', '06:35', '--:--', 0, 2, 1001, '1'],
    ],
  },
  {
    number: '12393', name: 'SAMPOORNA KRANTI', type: 'Superfast', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 74, template: 'superfast',
    stops: [
      ['PNBE', '--:--', '19:25', 0, 1, 0, '4'],
      ['DDU', '22:22', '22:32', 10, 1, 214, '5'],
      ['PRYJ', '00:45', '00:50', 5, 2, 367, '6'],
      ['CNB', '03:05', '03:10', 5, 2, 561, '5'],
      ['NDLS', '07:55', '--:--', 0, 2, 1001, '15'],
    ],
  },
  {
    number: '12424', name: 'DBRT RAJDHANI EXP', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 78, template: 'rajdhani',
    stops: [
      ['NDLS', '--:--', '16:20', 0, 1, 0, '12'],
      ['CNB', '21:05', '21:10', 5, 1, 440, '1'],
      ['PRYJ', '23:10', '23:12', 2, 1, 634, '1'],
      ['DDU', '01:30', '01:40', 10, 2, 787, '2'],
      ['PNBE', '04:05', '04:15', 10, 2, 1001, '1'],
      ['NJP', '12:55', '13:05', 10, 2, 1489, '2'],
      ['GHY', '18:55', '--:--', 0, 2, 1906, '1'],
    ],
  },
  {
    number: '12802', name: 'PURUSHOTTAM EXP', type: 'Superfast', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 62, template: 'superfast',
    stops: [
      ['NDLS', '--:--', '22:40', 0, 1, 0, '15'],
      ['CNB', '04:00', '04:05', 5, 2, 440, '4'],
      ['PRYJ', '06:55', '07:00', 5, 2, 634, '1'],
      ['DDU', '09:50', '10:00', 10, 2, 787, '2'],
      ['PURI', '04:55', '--:--', 0, 3, 1852, '1'],
    ],
  },
  {
    number: '12002', name: 'NDLS SHATABDI EXP', type: 'Shatabdi', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 85, template: 'shatabdi',
    stops: [
      ['NDLS', '--:--', '06:00', 0, 1, 0, '1'],
      ['AGC', '07:50', '07:55', 5, 1, 195, '2'],
      ['GWL', '09:15', '09:20', 5, 1, 313, '1'],
      ['VGLJ', '10:35', '10:43', 8, 1, 410, '1'],
      ['BPL', '14:05', '14:15', 10, 1, 701, '1'],
      ['RKMP', '14:40', '--:--', 0, 1, 708, '1'],
    ],
  },
  {
    number: '12001', name: 'RKMP NDLS SHATABDI', type: 'Shatabdi', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 85, template: 'shatabdi',
    stops: [
      ['RKMP', '--:--', '15:10', 0, 1, 0, '1'],
      ['BPL', '15:25', '15:35', 10, 1, 7, '2'],
      ['VGLJ', '18:35', '18:43', 8, 1, 298, '2'],
      ['GWL', '19:48', '19:53', 5, 1, 395, '2'],
      ['AGC', '21:15', '21:20', 5, 1, 513, '1'],
      ['NDLS', '23:50', '--:--', 0, 1, 708, '1'],
    ],
  },
  {
    number: '12050', name: 'GATIMAAN EXPRESS', type: 'Shatabdi', run_days: '1,2,3,4,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 98, template: 'shatabdi',
    stops: [
      ['NZM', '--:--', '08:10', 0, 1, 0, '5'],
      ['AGC', '09:50', '09:55', 5, 1, 188, '1'],
      ['GWL', '11:08', '11:10', 2, 1, 306, '1'],
      ['VGLJ', '12:35', '--:--', 0, 1, 403, '2'],
    ],
  },
  {
    number: '12622', name: 'TAMIL NADU EXP', type: 'Superfast', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 66, template: 'superfast',
    stops: [
      ['NDLS', '--:--', '21:05', 0, 1, 0, '7'],
      ['AGC', '23:25', '23:30', 5, 1, 195, '1'],
      ['GWL', '01:12', '01:15', 3, 2, 313, '1'],
      ['VGLJ', '02:35', '02:43', 8, 2, 410, '1'],
      ['BPL', '06:35', '06:45', 10, 2, 701, '1'],
      ['NGP', '12:50', '13:00', 10, 2, 1090, '1'],
      ['BZA', '23:15', '23:25', 10, 2, 1751, '1'],
      ['MAS', '06:15', '--:--', 0, 3, 2182, '4'],
    ],
  },
  {
    number: '12621', name: 'TAMIL NADU EXP', type: 'Superfast', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 66, template: 'superfast',
    stops: [
      ['MAS', '--:--', '22:00', 0, 1, 0, '2'],
      ['BZA', '04:05', '04:15', 10, 2, 431, '6'],
      ['NGP', '14:15', '14:25', 10, 2, 1092, '2'],
      ['BPL', '20:10', '20:20', 10, 2, 1481, '2'],
      ['VGLJ', '23:55', '00:03', 8, 3, 1772, '2'],
      ['GWL', '01:15', '01:18', 3, 3, 1869, '2'],
      ['AGC', '03:05', '03:10', 5, 3, 1987, '2'],
      ['NDLS', '06:30', '--:--', 0, 3, 2182, '5'],
    ],
  },
  {
    number: '22692', name: 'SBC RAJDHANI EXP', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 72, template: 'rajdhani',
    stops: [
      ['NZM', '--:--', '19:50', 0, 1, 0, '1'],
      ['VGLJ', '00:25', '00:33', 8, 2, 403, '1'],
      ['BPL', '03:50', '03:58', 8, 2, 694, '1'],
      ['NGP', '09:05', '09:10', 5, 2, 1083, '1'],
      ['SC', '17:05', '17:20', 15, 2, 1660, '1'],
      ['SBC', '05:20', '--:--', 0, 3, 2368, '1'],
    ],
  },
  {
    number: '22691', name: 'NZM RAJDHANI EXP', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 72, template: 'rajdhani',
    stops: [
      ['SBC', '--:--', '20:00', 0, 1, 0, '1'],
      ['SC', '07:05', '07:20', 15, 2, 708, '1'],
      ['NGP', '15:05', '15:10', 5, 2, 1285, '2'],
      ['BPL', '20:10', '20:18', 8, 2, 1674, '2'],
      ['VGLJ', '23:35', '23:43', 8, 2, 1965, '2'],
      ['NZM', '05:30', '--:--', 0, 3, 2368, '3'],
    ],
  },
  {
    number: '12958', name: 'SBIB SJ RAJDHANI', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 78, template: 'rajdhani',
    stops: [
      ['NDLS', '--:--', '19:55', 0, 1, 0, '2'],
      ['JP', '00:25', '00:35', 10, 2, 308, '1'],
      ['AII', '02:35', '02:45', 10, 2, 442, '1'],
      ['ADI', '09:30', '--:--', 0, 2, 934, '1'],
    ],
  },
  {
    number: '12957', name: 'NDLS SJ RAJDHANI', type: 'Rajdhani', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 78, template: 'rajdhani',
    stops: [
      ['ADI', '--:--', '17:50', 0, 1, 0, '1'],
      ['AII', '00:15', '00:25', 10, 2, 492, '2'],
      ['JP', '02:20', '02:30', 10, 2, 626, '1'],
      ['NDLS', '07:30', '--:--', 0, 2, 934, '2'],
    ],
  },
  {
    number: '12009', name: 'MMCT ADI SHATABDI', type: 'Shatabdi', run_days: '1,2,3,4,5,6', pantry: 1, catering_included: 1, avg_speed_kmph: 79, template: 'shatabdi',
    stops: [
      ['MMCT', '--:--', '06:20', 0, 1, 0, '1'],
      ['ST', '09:10', '09:15', 5, 1, 263, '1'],
      ['BRC', '10:42', '10:47', 5, 1, 392, '1'],
      ['ADI', '12:40', '--:--', 0, 1, 493, '2'],
    ],
  },
  {
    number: '12010', name: 'ADI MMCT SHATABDI', type: 'Shatabdi', run_days: '1,2,3,4,5,6', pantry: 1, catering_included: 1, avg_speed_kmph: 79, template: 'shatabdi',
    stops: [
      ['ADI', '--:--', '14:50', 0, 1, 0, '2'],
      ['BRC', '16:20', '16:25', 5, 1, 101, '2'],
      ['ST', '17:55', '18:00', 5, 1, 230, '2'],
      ['MMCT', '21:15', '--:--', 0, 1, 493, '1'],
    ],
  },
  {
    number: '20608', name: 'MAS MYS VANDE BHARAT', type: 'Vande Bharat', run_days: '1,2,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 77, template: 'vande',
    stops: [
      ['MAS', '--:--', '05:50', 0, 1, 0, '2'],
      ['KPD', '07:23', '07:25', 2, 1, 130, '1'],
      ['SBC', '10:20', '10:25', 5, 1, 359, '7'],
      ['MYS', '12:20', '--:--', 0, 1, 497, '1'],
    ],
  },
  {
    number: '12164', name: 'MAS LTT EXPRESS', type: 'Express', run_days: '1,2,3,4,5,6,7', pantry: 1, catering_included: 0, avg_speed_kmph: 58, template: 'express',
    stops: [
      ['MAS', '--:--', '18:25', 0, 1, 0, '8'],
      ['PUNE', '12:40', '12:50', 10, 2, 1089, '1'],
      ['CSMT', '16:15', '--:--', 0, 2, 1281, '14'],
    ],
  },
  {
    number: '12260', name: 'NDLS SDAH DURONTO', type: 'Duronto', run_days: '1,2,4,5,6', pantry: 1, catering_included: 1, avg_speed_kmph: 84, template: 'duronto',
    stops: [
      ['NDLS', '--:--', '19:45', 0, 1, 0, '12'],
      ['CNB', '00:25', '00:30', 5, 2, 440, '1'],
      ['DDU', '04:05', '04:12', 7, 2, 787, '1'],
      ['DHN', '08:40', '08:45', 5, 2, 1188, '2'],
      ['HWH', '12:35', '--:--', 0, 2, 1451, '11'],
    ],
  },
  {
    number: '12008', name: 'MYS MAS SHATABDI', type: 'Shatabdi', run_days: '1,2,4,5,6,7', pantry: 1, catering_included: 1, avg_speed_kmph: 73, template: 'shatabdi',
    stops: [
      ['MYS', '--:--', '14:15', 0, 1, 0, '1'],
      ['SBC', '16:15', '16:20', 5, 1, 138, '1'],
      ['KPD', '19:20', '19:22', 2, 1, 367, '2'],
      ['MAS', '21:25', '--:--', 0, 1, 497, '3'],
    ],
  },
];

const ALERTS = [
  {
    title: 'Demo Simulator Notice',
    message: 'Tarianis Demo Railway is an independent educational simulator with mock schedules, seat inventory, PNR status, and payments. Not affiliated with any official railway operator.',
    severity: 'warning',
  },
  {
    title: 'Tatkal Booking Timings',
    message: 'In this demo simulator, Tatkal (TQ) and Premium Tatkal (PT) quotas are open anytime for testing fare surges and berth allocation rules.',
    severity: 'info',
  },
  {
    title: 'Sample PNRs Ready to Check',
    message: 'Try PNR 2849103852 (Confirmed), 4192837465 (RAC), or 6573829104 (Waitlisted) on the PNR Status tab.',
    severity: 'success',
  },
  {
    title: 'Special Vande Bharat Frequency',
    message: 'Train 22436/22435 NDLS-BSB Vande Bharat Express operates 6 days a week (except Thursday) with Executive Chair Car (EC) and Chair Car (CC).',
    severity: 'info',
  },
];

function formatDateOffset(daysOffset) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + daysOffset);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function deterministicRand(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function ensureInventory(db, trainNumber, classCode, journeyDate, quota) {
  const existing = db.prepare(
    'SELECT * FROM inventory WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?'
  ).get(trainNumber, classCode, journeyDate, quota);
  if (existing) return existing;

  const r = deterministicRand(`${trainNumber}:${classCode}:${journeyDate}:${quota}`);
  const dayOffset = Math.max(0, Math.round((new Date(`${journeyDate}T12:00:00`) - new Date()) / 86400000));

  let available = 0;
  let rac = 0;
  let wl = 0;

  // Realistic mix: most near dates have some AVL, some RAC, some WL
  if (quota === 'TQ' || quota === 'PT') {
    if (r < 0.55) available = Math.floor(8 + r * 38);
    else if (r < 0.78) rac = 0, wl = Math.floor(3 + (r - 0.55) * 35);
    else available = Math.floor(2 + r * 14);
  } else {
    const boost = Math.min(dayOffset * 3, 45);
    if (r < 0.68 || dayOffset > 6) {
      available = Math.floor(14 + r * 95 + boost);
    } else if (r < 0.84 && ['SL', '3A', '3E', '2A'].includes(classCode)) {
      rac = Math.floor(2 + (r - 0.68) * 60);
    } else {
      wl = Math.floor(2 + (r - 0.75) * 65);
    }
  }

  db.prepare(
    'INSERT OR IGNORE INTO inventory (train_number, class_code, journey_date, quota, available_seats, rac_count, wl_count) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(trainNumber, classCode, journeyDate, quota, available, rac, wl);

  return db.prepare(
    'SELECT * FROM inventory WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?'
  ).get(trainNumber, classCode, journeyDate, quota);
}

function seedDatabase({ force = false } = {}) {
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) as c FROM stations').get().c;
  if (count > 0 && !force) {
    return;
  }

  const now = new Date().toISOString();

  withTransaction(db, () => {
    if (force) {
      db.exec('DELETE FROM booking_passengers; DELETE FROM bookings; DELETE FROM master_passengers; DELETE FROM inventory; DELETE FROM train_classes; DELETE FROM train_stops; DELETE FROM trains; DELETE FROM stations; DELETE FROM alerts; DELETE FROM users;');
    }

    const insertStation = db.prepare(
      'INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES (?, ?, ?, ?, ?)'
    );
    for (const s of STATIONS) {
      insertStation.run(s.code, s.name, s.city, s.state, s.zone);
    }

    const insertTrain = db.prepare(
      'INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertStop = db.prepare(
      'INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertClass = db.prepare(
      'INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );

    for (const t of TRAINS) {
      insertTrain.run(t.number, t.name, t.type, t.run_days, t.pantry, t.catering_included, t.avg_speed_kmph);
      t.stops.forEach((st, idx) => {
        insertStop.run(t.number, idx + 1, st[0], st[1], st[2], st[3], st[4], st[5], st[6]);
      });
      const classes = CLASS_TEMPLATES[t.template] || CLASS_TEMPLATES.express;
      for (const c of classes) {
        insertClass.run(
          t.number, c.class_code, c.coaches, c.seats_per_coach, c.coach_prefix,
          c.base_rate_per_km, c.min_fare, c.reservation_charge, c.superfast_charge, c.catering_charge
        );
      }
    }

    // Seed next 14 days of inventory for GN and TQ
    for (const t of TRAINS) {
      const classes = CLASS_TEMPLATES[t.template] || CLASS_TEMPLATES.express;
      for (let d = 0; d < 14; d++) {
        const dt = formatDateOffset(d);
        for (const c of classes) {
          ensureInventory(db, t.number, c.class_code, dt, 'GN');
          ensureInventory(db, t.number, c.class_code, dt, 'TQ');
        }
      }
    }

    // Alerts
    const insertAlert = db.prepare('INSERT INTO alerts (title, message, severity, created_at) VALUES (?, ?, ?, ?)');
    for (const a of ALERTS) {
      insertAlert.run(a.title, a.message, a.severity, now);
    }

    // Demo user
    const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get('demo_user');
    let demoUserId;
    if (!existingUser) {
      const { hash, salt } = hashPassword('demo1234');
      const r = db.prepare(
        'INSERT INTO users (username, email, full_name, phone, password_hash, password_salt, wallet_balance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run('demo_user', 'demo@tarianis-railway.local', 'Aarav Sharma', '9876543210', hash, salt, 25000, now);
      demoUserId = Number(r.lastInsertRowid);
    } else {
      demoUserId = existingUser.id;
    }

    // Master list passengers
    const mpCount = db.prepare('SELECT COUNT(*) as c FROM master_passengers WHERE user_id = ?').get(demoUserId).c;
    if (mpCount === 0) {
      const insertMP = db.prepare(
        'INSERT INTO master_passengers (user_id, name, age, gender, berth_pref, food_pref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      insertMP.run(demoUserId, 'Aarav Sharma', 29, 'M', 'LB', 'VEG', now);
      insertMP.run(demoUserId, 'Priya Sharma', 27, 'F', 'SL', 'VEG', now);
      insertMP.run(demoUserId, 'Ramesh Sharma', 63, 'M', 'LB', 'VEG', now);
    }

    // Sample bookings / PNRs for instant testing
    const sampleBookings = [
      {
        pnr: '2849103852',
        tx: 'TXN1000284910',
        train: '12952',
        from: 'NDLS',
        to: 'MMCT',
        dateOffset: 3,
        cls: '3A',
        quota: 'GN',
        status: 'CNF',
        chart: 'CHART NOT PREPARED',
        pax: [
          { name: 'Aarav Sharma', age: 29, gender: 'M', bp: 'LB', food: 'VEG', bs: 'CNF/B4/17/LB', cs: 'CNF/B4/17/LB', coach: 'B4', berthNo: 17, bt: 'LB' },
          { name: 'Priya Sharma', age: 27, gender: 'F', bp: 'SL', food: 'VEG', bs: 'CNF/B4/23/SL', cs: 'CNF/B4/23/SL', coach: 'B4', berthNo: 23, bt: 'SL' },
        ],
      },
      {
        pnr: '4192837465',
        tx: 'TXN1000419283',
        train: '22436',
        from: 'NDLS',
        to: 'BSB',
        dateOffset: 5,
        cls: 'CC',
        quota: 'GN',
        status: 'RAC',
        chart: 'CHART NOT PREPARED',
        pax: [
          { name: 'Ramesh Sharma', age: 63, gender: 'M', bp: 'WS', food: 'VEG', bs: 'RAC/7/0', cs: 'RAC/4/0', coach: 'C6', berthNo: null, bt: 'RAC' },
        ],
      },
      {
        pnr: '6573829104',
        tx: 'TXN1000657382',
        train: '12302',
        from: 'NDLS',
        to: 'HWH',
        dateOffset: 2,
        cls: '2A',
        quota: 'TQ',
        status: 'WL',
        chart: 'CHART NOT PREPARED',
        pax: [
          { name: 'Vikram Mehta', age: 34, gender: 'M', bp: 'UB', food: 'NON_VEG', bs: 'TQWL/9', cs: 'TQWL/5', coach: null, berthNo: null, bt: 'WL' },
        ],
      },
    ];

    const insertBooking = db.prepare(`
      INSERT OR IGNORE INTO bookings (
        pnr, transaction_id, user_id, train_number, from_code, to_code, boarding_code,
        journey_date, arrival_date, class_code, quota, status, total_fare, fare_breakdown_json,
        contact_email, contact_phone, payment_method, travel_insurance, auto_upgrade,
        refund_amount, chart_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertBP = db.prepare(`
      INSERT INTO booking_passengers (
        pnr, seq, name, age, gender, berth_pref, food_pref, booking_status, current_status,
        coach, berth_no, berth_type, fare
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const sb of sampleBookings) {
      if (db.prepare('SELECT pnr FROM bookings WHERE pnr = ?').get(sb.pnr)) continue;
      const fromStop = db.prepare('SELECT * FROM train_stops WHERE train_number = ? AND station_code = ?').get(sb.train, sb.from);
      const toStop = db.prepare('SELECT * FROM train_stops WHERE train_number = ? AND station_code = ?').get(sb.train, sb.to);
      const tCls = db.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').get(sb.train, sb.cls);
      const train = db.prepare('SELECT * FROM trains WHERE number = ?').get(sb.train);
      const jDate = formatDateOffset(sb.dateOffset);
      const dayDiff = Math.max(0, toStop.day_num - fromStop.day_num);
      const arrDate = formatDateOffset(sb.dateOffset + dayDiff);

      const fare = calculateFare({
        trainClass: tCls,
        distanceKm: toStop.distance_km - fromStop.distance_km,
        quota: sb.quota,
        passengers: sb.pax.map((p) => ({ age: p.age, food_pref: p.food })),
        travelInsurance: true,
        cateringIncluded: Boolean(train.catering_included),
      });

      insertBooking.run(
        sb.pnr, sb.tx, demoUserId, sb.train, sb.from, sb.to, sb.from,
        jDate, arrDate, sb.cls, sb.quota, sb.status, fare.grandTotal, JSON.stringify(fare),
        'demo@tarianis-railway.local', '9876543210', 'Demo UPI', 1, 0,
        0, sb.chart, now
      );

      sb.pax.forEach((p, idx) => {
        insertBP.run(
          sb.pnr, idx + 1, p.name, p.age, p.gender, p.bp, p.food,
          p.bs, p.cs, p.coach, p.berthNo, p.bt, fare.perPassengerFares[idx] || 0
        );
      });
    }
  });
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  seedDatabase({ force });
  console.log(`Seeded Tarianis Demo Railway database successfully${force ? ' (forced reset)' : ''}.`);
}

module.exports = { seedDatabase, ensureInventory, formatDateOffset };
