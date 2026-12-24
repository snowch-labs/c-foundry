// The course without a connection: shell/course-worker.js reads the lessons that
// were saved or visited. This file stands beside the first page, because a
// service worker serves only its own folder.
self.COURSE_ID = 'c-foundry';
importScripts('shell/course-worker.js');
