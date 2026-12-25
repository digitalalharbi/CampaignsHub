<?php

declare(strict_types=1);

/* The API envelope, in English (I18N-001). Same keys as `lang/ar/api.php`. */

return [
    'ok' => 'Operation completed successfully.',
    'failed' => 'The request could not be processed.',

    'validation' => 'The submitted data is invalid.',
    'unauthenticated' => 'Your session is not valid. Please sign in.',
    'unauthorized' => 'This action is unauthorized.',
    'csrf' => 'This page has expired. Please refresh and try again.',
    'not_found' => 'The requested resource was not found.',
    'workspace_changed' => 'Your workspace was changed in another tab. Nothing was done here. Choose the workspace to continue in.',
    'schedule_duplicate' => 'This report is already scheduled with the same settings. Edit the existing schedule instead of adding a copy.',
    'portal_unavailable' => 'This service is not available yet. We will announce it when it opens.',
    'report_send_unavailable' => 'The report was not sent: email sending is not available, and nothing reached any recipient. Use a secure link or export the file instead.',
    'report_mail_link_unavailable' => 'The report was not sent: the chosen link is paused or its address cannot be read. Choose an active link or create a new one.',
    'report_mail_schedule_needs_live' => 'A rhythm needs a live link: each message is about a new period, so its button must open a link that moves with it.',
    'report_mail_schedule_limit' => 'No new rhythm can be added: the workspace has reached its limit of active rhythms. Stop one you no longer need, then try again.',
    'report_is_draft' => 'This report is a draft that has not been published. Publish it from the report editor first.',
    'report_not_a_draft' => 'This report is published, not a draft; edit it from the report\'s own actions.',
    'report_regenerate_needs_confirmation' => 'This replaces the stored copy of the report. Confirm to keep the current copy in the report\'s history and build a new one.',
    'report_restore_needs_confirmation' => 'This puts the older copy back in place of the current one. Confirm to keep the current copy in the report\'s history.',
    'report_is_rebuilding' => 'This report is being rebuilt right now. Wait for it to finish, then restore the copy.',
    'too_many_requests' => 'Too many requests. Please try again shortly.',
    'server_error' => 'Something went wrong. Please try again.',

    'password_reset_sent' => 'If an account exists for that email, a reset link has been sent.',
    'password_reset_done' => 'Your password has been updated. You can sign in now.',

    'contact_received' => 'Thank you — your message has been received and we will reply by email.',
    'support_ticket_created' => 'Your ticket has been created. Keep the reference to follow it up.',
    'data_request_received' => 'Your request has been recorded and will be reviewed.',
    'data_request_verification_failed' => 'That code could not be verified. Check the reference, the email and the code, or ask for a new code.',
    'data_request_verified' => 'Your request is verified and is now in review.',
    'data_request_not_found' => 'No request matches that reference and email.',
    'data_deletion_callback_unconfigured' => 'This platform has no credentials configured, so its signature cannot be verified.',
    'policies_not_accepted' => 'You must accept: :documents',
];
