import 'package:flutter/material.dart';

import '../../app/app_state.dart';
import '../../core/models/legal_models.dart';

class AddCaseScreen extends StatefulWidget {
  const AddCaseScreen({
    required this.appState,
    this.initialCaseNumber,
    this.initialClientName,
    this.initialCourt,
    this.initialCaseType,
    this.initialFacts,
    this.initialAdversary,
    this.initialLegalClaims,
    super.key,
  });

  final AppState appState;
  final String? initialCaseNumber;
  final String? initialClientName;
  final String? initialCourt;
  final String? initialCaseType;
  final String? initialFacts;
  final String? initialAdversary;
  final String? initialLegalClaims;

  @override
  State<AddCaseScreen> createState() => _AddCaseScreenState();
}

class _AddCaseScreenState extends State<AddCaseScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _caseNumber;
  late final TextEditingController _clientName;
  late final TextEditingController _court;
  late Future<Map<int, String>> _types;
  int? _selectedType;
  String? _selectedTitle;
  late final TextEditingController _facts;
  late final TextEditingController _adversary;
  late final TextEditingController _legalClaims;
  bool _isSaving = false;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    _caseNumber = TextEditingController(text: widget.initialCaseNumber);
    _clientName = TextEditingController(text: widget.initialClientName);
    _court = TextEditingController(text: widget.initialCourt);
    _types = _loadTypes();
    _facts = TextEditingController(text: widget.initialFacts);
    _adversary = TextEditingController(text: widget.initialAdversary);
    _legalClaims = TextEditingController(text: widget.initialLegalClaims);
  }

  @override
  void dispose() {
    _caseNumber.dispose();
    _clientName.dispose();
    _court.dispose();
    _facts.dispose();
    _adversary.dispose();
    _legalClaims.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('إضافة قضية')),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: <Widget>[
              TextFormField(
                key: const Key('case_number_field'),
                controller: _caseNumber,
                decoration: const InputDecoration(labelText: 'رقم القضية'),
                validator: _required,
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('client_name_field'),
                controller: _clientName,
                decoration: const InputDecoration(labelText: 'اسم العميل'),
                validator: _required,
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('court_field'),
                controller: _court,
                decoration: const InputDecoration(labelText: 'المحكمة'),
                validator: _required,
              ),
              const SizedBox(height: 12),
              FutureBuilder<Map<int, String>>(
                future: _types,
                builder: (context, snapshot) {
                  if (snapshot.connectionState != ConnectionState.done) {
                    return const LinearProgressIndicator();
                  }
                  final types = snapshot.data;
                  if (types == null || types.isEmpty) {
                    return TextButton(
                      onPressed: () => setState(() => _types = _loadTypes()),
                      child: const Text(
                        'تعذّر تحميل أنواع القضايا · إعادة المحاولة',
                      ),
                    );
                  }
                  return DropdownButtonFormField<int>(
                    key: const Key('case_type_field'),
                    isExpanded: true,
                    initialValue: _selectedType,
                    decoration: const InputDecoration(labelText: 'نوع القضية'),
                    items: [
                      for (final type in types.entries)
                        DropdownMenuItem(
                          value: type.key,
                          child: Text(type.value),
                        ),
                    ],
                    onChanged: (id) => setState(() {
                      _selectedType = id;
                      _selectedTitle = types[id];
                    }),
                    validator: (id) => id == null ? 'هذا الحقل مطلوب' : null,
                  );
                },
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('adversary_field'),
                controller: _adversary,
                decoration: const InputDecoration(
                  labelText: 'اسم الخصم',
                  hintText: 'المدعي أو المدعى عليه المقابل',
                ),
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('facts_field'),
                controller: _facts,
                decoration: const InputDecoration(
                  labelText: 'وقائع القضية',
                  hintText: 'اكتب الوقائع الأساسية أو راجع النص القادم من OCR',
                ),
                minLines: 4,
                maxLines: 7,
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('legal_claims_field'),
                controller: _legalClaims,
                decoration: const InputDecoration(
                  labelText: 'الطلبات والأساس القانوني',
                  hintText: 'مثال: إلزام الخصم بالسداد، التعويض، المصروفات',
                ),
                minLines: 3,
                maxLines: 6,
              ),
              if (_errorMessage != null) ...<Widget>[
                const SizedBox(height: 12),
                Text(
                  _errorMessage!,
                  style: const TextStyle(
                    color: Colors.redAccent,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
              const SizedBox(height: 24),
              FilledButton(
                key: const Key('save_case_button'),
                onPressed: _isSaving ? null : _save,
                child: _isSaving
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2.4),
                      )
                    : const Text('حفظ القضية'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  String? _required(String? value) {
    if (value == null || value.trim().isEmpty) {
      return 'هذا الحقل مطلوب';
    }
    return null;
  }

  Future<Map<int, String>> _loadTypes() async {
    final types = await widget.appState.apiService.caseTypes();
    final match = types.entries
        .where((entry) => entry.value.trim() == widget.initialCaseType?.trim())
        .firstOrNull;
    _selectedType = match?.key;
    _selectedTitle = match?.value;
    return types;
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate() || _selectedType == null) {
      return;
    }

    setState(() {
      _isSaving = true;
      _errorMessage = null;
    });

    try {
      await widget.appState.addCase(
        AddCaseInput(
          caseNumber: _caseNumber.text.trim(),
          clientName: _clientName.text.trim(),
          court: _court.text.trim(),
          caseType: _selectedTitle!,
          caseTypeId: _selectedType!,
          facts: _facts.text.trim(),
          adversary: _adversary.text.trim(),
          legalClaims: _legalClaims.text.trim(),
        ),
      );
      if (mounted) {
        Navigator.of(context).pop();
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _errorMessage =
              'تعذر حفظ القضية. راجع الاتصال أو البيانات ثم حاول مرة أخرى.';
          _isSaving = false;
        });
      }
    }
  }
}
